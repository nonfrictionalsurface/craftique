import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  PopupCampaignSchema,
  sanitizePopupHtml,
  ThemeSettingSchema,
} from "@craftique/shared";
import { AppError, sendPartialCacheWarning } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import {
  assertEtagMatches,
  requireIfMatchDate,
  setEtagHeader,
} from "../../lib/optimistic-lock.js";
import { verifyR2ImageOrPurge, type R2StorageAdapter } from "../../lib/r2-client.js";
import type { StorefrontRevalidator } from "../../lib/revalidate.js";
import type { createAuthGuards } from "../../plugins/auth-context.js";

export interface AdminExperienceDeps {
  prisma: PrismaClient;
  authGuards: ReturnType<typeof createAuthGuards>;
  r2Client: R2StorageAdapter;
  revalidator: StorefrontRevalidator;
}

export function registerAdminExperienceRoutes(
  app: FastifyInstance,
  deps: AdminExperienceDeps
): void {
  const { prisma, authGuards, r2Client, revalidator } = deps;
  const adminOnly = { preHandler: [authGuards.requireAdmin] };

  // ==========================================================================
  // 1. DESIGN STUDIO (Singleton ThemeSetting + WCAG AA + If-Match + 207)
  // ==========================================================================
  app.get("/v1/admin/theme", adminOnly, async (_req, reply) => {
    const theme = await prisma.themeSetting.findUnique({
      where: { id: "ACTIVE_THEME" },
    });
    if (!theme) throw new AppError(404, "NOT_FOUND", "Active theme not found.");
    setEtagHeader(reply, theme.updatedAt);
    return reply.code(200).send({ data: theme });
  });

  app.put("/v1/admin/theme", adminOnly, async (req, reply) => {
    const expectedAt = requireIfMatchDate(req);
    const body = ThemeSettingSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.themeSetting.findUnique({
        where: { id: "ACTIVE_THEME" },
      });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Active theme not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.themeSetting.updateMany({
        where: { id: "ACTIVE_THEME", updatedAt: existing.updatedAt },
        data: {
          layoutStyle: body.layoutStyle,
          headerVariant: body.headerVariant,
          heroVariant: body.heroVariant,
          tokensJson: body.tokensJson as Prisma.InputJsonValue,
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Theme modified concurrently.");

      const row = await tx.themeSetting.findUniqueOrThrow({
        where: { id: "ACTIVE_THEME" },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "THEME_UPDATED",
        entityType: "ThemeSetting",
        entityId: "ACTIVE_THEME",
        changesJson: body as unknown as Prisma.InputJsonValue,
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    const rev = await revalidator.revalidate(["theme"]);
    if (!rev.ok) {
      return sendPartialCacheWarning(reply, updated);
    }
    return reply.code(200).send({ data: updated });
  });

  // ==========================================================================
  // 2. CREATIVE POPUP CAMPAIGNS CRUD (POPUP_SANITIZE_PROFILE + R2 + 207)
  // ==========================================================================
  app.get("/v1/admin/popups", adminOnly, async (_req, reply) => {
    const rows = await prisma.popupCampaign.findMany({
      where: { deletedAt: null },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
    });
    return reply.code(200).send({ data: rows });
  });

  app.post("/v1/admin/popups", adminOnly, async (req, reply) => {
    const body = PopupCampaignSchema.parse(req.body);
    if (body.imageKey) {
      await verifyR2ImageOrPurge(r2Client, body.imageKey);
    }
    const sanitized = sanitizePopupHtml(body.bodyHtml);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.popupCampaign.create({
        data: {
          name: body.name,
          archetype: body.archetype,
          motionPreset: body.motionPreset,
          headline: body.headline,
          bodyHtmlSanitized: sanitized,
          badgeText: body.badgeText ?? null,
          imageKey: body.imageKey ?? null,
          primaryCtaLabel: body.primaryCtaLabel,
          primaryCtaPath: body.primaryCtaPath,
          secondaryCtaLabel: body.secondaryCtaLabel ?? null,
          secondaryCtaPath: body.secondaryCtaPath ?? null,
          styleTokensJson: body.styleTokensJson as Prisma.InputJsonValue,
          triggerRulesJson: body.triggerRulesJson as Prisma.InputJsonValue,
          targetRoutesJson: body.targetRoutesJson as Prisma.InputJsonValue,
          audience: body.audience,
          frequencyCap: body.frequencyCap,
          priority: body.priority,
          startsAt: body.startsAt ? new Date(body.startsAt) : null,
          endsAt: body.endsAt ? new Date(body.endsAt) : null,
          isActive: body.isActive,
        },
      });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "POPUP_CREATED",
        entityType: "PopupCampaign",
        entityId: row.id,
        changesJson: { name: row.name, isActive: row.isActive },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, created.updatedAt);
    const rev = await revalidator.revalidate(["popups"]);
    if (!rev.ok) {
      return sendPartialCacheWarning(reply, created);
    }
    return reply.code(201).send({ data: created });
  });

  app.put("/v1/admin/popups/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);
    const body = PopupCampaignSchema.parse(req.body);

    const existing = await prisma.popupCampaign.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Popup campaign not found.");
    assertEtagMatches(expectedAt, existing.updatedAt);

    if (body.imageKey && body.imageKey !== existing.imageKey) {
      await verifyR2ImageOrPurge(r2Client, body.imageKey);
    }
    const sanitized = sanitizePopupHtml(body.bodyHtml);

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.popupCampaign.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: {
          name: body.name,
          archetype: body.archetype,
          motionPreset: body.motionPreset,
          headline: body.headline,
          bodyHtmlSanitized: sanitized,
          badgeText: body.badgeText ?? null,
          imageKey: body.imageKey ?? null,
          primaryCtaLabel: body.primaryCtaLabel,
          primaryCtaPath: body.primaryCtaPath,
          secondaryCtaLabel: body.secondaryCtaLabel ?? null,
          secondaryCtaPath: body.secondaryCtaPath ?? null,
          styleTokensJson: body.styleTokensJson as Prisma.InputJsonValue,
          triggerRulesJson: body.triggerRulesJson as Prisma.InputJsonValue,
          targetRoutesJson: body.targetRoutesJson as Prisma.InputJsonValue,
          audience: body.audience,
          frequencyCap: body.frequencyCap,
          priority: body.priority,
          startsAt: body.startsAt ? new Date(body.startsAt) : null,
          endsAt: body.endsAt ? new Date(body.endsAt) : null,
          isActive: body.isActive,
        },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Popup modified concurrently.");
      const row = await tx.popupCampaign.findUniqueOrThrow({ where: { id } });
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "POPUP_UPDATED",
        entityType: "PopupCampaign",
        entityId: id,
        changesJson: { name: row.name, isActive: row.isActive },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
      return row;
    });

    setEtagHeader(reply, updated.updatedAt);
    const rev = await revalidator.revalidate(["popups"]);
    if (!rev.ok) {
      return sendPartialCacheWarning(reply, updated);
    }
    return reply.code(200).send({ data: updated });
  });

  app.delete("/v1/admin/popups/:id", adminOnly, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(req.params);
    const expectedAt = requireIfMatchDate(req);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.popupCampaign.findFirst({ where: { id, deletedAt: null } });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Popup campaign not found.");
      assertEtagMatches(expectedAt, existing.updatedAt);

      const res = await tx.popupCampaign.updateMany({
        where: { id, updatedAt: existing.updatedAt, deletedAt: null },
        data: { deletedAt: new Date(), isActive: false },
      });
      if (res.count !== 1) throw new AppError(409, "STALE_DATA", "Popup modified concurrently.");
      await writeAuditLog(tx, {
        adminId: req.adminAuth!.sub,
        actorType: "L2_ADMIN",
        actorLabel: req.adminAuth!.sub,
        action: "POPUP_SOFT_DELETED",
        entityType: "PopupCampaign",
        entityId: id,
        changesJson: { name: existing.name },
        ipAddress: req.clientIp,
        requestId: req.id,
      });
    });

    const rev = await revalidator.revalidate(["popups"]);
    if (!rev.ok) {
      return sendPartialCacheWarning(reply, { deleted: true });
    }
    return reply.code(200).send({ data: { deleted: true } });
  });
}