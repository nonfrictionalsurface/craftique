"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BookOpen, Gift, Image as ImageIcon, Plus, Save, Trash2 } from "lucide-react";
import { adminApi, formatInr, toEtag } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

type ContentTab = "packaging" | "portfolio" | "cms";

interface AdminPackaging {
  id: string;
  name: string;
  description: string;
  price: string;
  isActive: boolean;
  updatedAt: string;
}

interface AdminPortfolio {
  id: string;
  title: string;
  slug: string;
  description: string;
  imageKey: string;
  displayOrder: number;
  isPublished: boolean;
  updatedAt: string;
}

interface AdminCmsPage {
  id: string;
  slug: string;
  title: string;
  bodyHtmlSanitized: string;
  isPublished: boolean;
  updatedAt: string;
}

export default function AdminContentPage() {
  const [tab, setTab] = useState<ContentTab>("packaging");
  const [packaging, setPackaging] = useState<AdminPackaging[]>([]);
  const [portfolio, setPortfolio] = useState<AdminPortfolio[]>([]);
  const [cmsPages, setCmsPages] = useState<AdminCmsPage[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);

  // Packaging Form
  const [pkgName, setPkgName] = useState("");
  const [pkgDesc, setPkgDesc] = useState("");
  const [pkgPrice, setPkgPrice] = useState("150.00");

  // Portfolio Form
  const [portTitle, setPortTitle] = useState("");
  const [portSlug, setPortSlug] = useState("");
  const [portDesc, setPortDesc] = useState("");
  const [portImageKey, setPortImageKey] = useState("portfolio/00000000-0000-4000-8000-000000000010.webp");

  // CMS Editor Form
  const [cmsEditId, setCmsEditId] = useState<string | null>(null);
  const [cmsEditUpdatedAt, setCmsEditUpdatedAt] = useState<string>("");
  const [cmsSlug, setCmsSlug] = useState("");
  const [cmsTitle, setCmsTitle] = useState("");
  const [cmsBody, setCmsBody] = useState("");

  const loadAll = useCallback(async () => {
    try {
      const [pkgRes, portRes, cmsRes] = await Promise.all([
        adminApi<AdminPackaging[]>("/admin/packaging-options").catch(() => adminApi<AdminPackaging[]>("/packaging-options")),
        adminApi<AdminPortfolio[]>("/admin/portfolio").catch(() => adminApi<AdminPortfolio[]>("/portfolio")),
        adminApi<AdminCmsPage[]>("/admin/cms").catch(() => ({ data: [] as AdminCmsPage[], etag: null, status: 200, cacheWarning: null })),
      ]);
      setPackaging(pkgRes.data);
      setPortfolio(portRes.data);
      setCmsPages(cmsRes.data);
    } catch {
      // AdminShell handles 401 redirect
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreatePackaging = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi("/admin/packaging-options", {
        method: "POST",
        body: JSON.stringify({
          name: pkgName.trim(),
          description: pkgDesc.trim(),
          price: Number.parseFloat(pkgPrice || "0").toFixed(2),
          isActive: true,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setPkgName("");
      setPkgDesc("");
      setFeedback("Packaging option added.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add packaging option.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePackaging = async (item: AdminPackaging) => {
    if (!window.confirm(`Retire packaging option "${item.name}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/packaging-options/${item.id}`, {
        method: "DELETE",
        ifMatch: toEtag(item.updatedAt),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback(`Retired "${item.name}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete packaging option.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi("/admin/portfolio", {
        method: "POST",
        body: JSON.stringify({
          title: portTitle.trim(),
          slug: portSlug.trim().toLowerCase(),
          description: portDesc.trim(),
          imageKey: portImageKey.trim(),
          displayOrder: portfolio.length + 1,
          isPublished: true,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setPortTitle("");
      setPortSlug("");
      setPortDesc("");
      setFeedback("Portfolio piece published.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish portfolio piece.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePortfolio = async (item: AdminPortfolio) => {
    if (!window.confirm(`Delete portfolio item "${item.title}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/portfolio/${item.id}`, {
        method: "DELETE",
        ifMatch: toEtag(item.updatedAt),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback(`Deleted "${item.title}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete portfolio item.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCms = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (cmsEditId) {
        const res = await adminApi(`/admin/cms/${cmsEditId}`, {
          method: "PUT",
          ifMatch: toEtag(cmsEditUpdatedAt),
          body: JSON.stringify({
            title: cmsTitle.trim(),
            bodyHtml: cmsBody,
            isPublished: true,
          }),
        });
        if (res.cacheWarning) setCacheWarning(res.cacheWarning);
        setFeedback(`Updated CMS page "/cms/${cmsSlug}" (HTML sanitized server-side).`);
      } else {
        const res = await adminApi("/admin/cms", {
          method: "POST",
          body: JSON.stringify({
            slug: cmsSlug.trim().toLowerCase(),
            title: cmsTitle.trim(),
            bodyHtml: cmsBody,
            isPublished: true,
          }),
        });
        if (res.cacheWarning) setCacheWarning(res.cacheWarning);
        setFeedback(`Created CMS page "/cms/${cmsSlug}".`);
      }
      setCmsEditId(null);
      setCmsSlug("");
      setCmsTitle("");
      setCmsBody("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save CMS page.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell cacheWarning={cacheWarning} onClearWarning={() => setCacheWarning(null)}>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">Editorial &amp; Wrapping</p>
          <h1 className="adm-h1">Packaging, Portfolio &amp; CMS</h1>
        </div>
      </div>

      {error && <div className="adm-alert" style={{ marginBottom: 16 }}><span>{error}</span></div>}
      {feedback && <div className="adm-alert adm-alert--ok" style={{ marginBottom: 16 }}><span>{feedback}</span></div>}

      <div className="adm-tabs" role="tablist" aria-label="Content sections">
        <button type="button" role="tab" className="adm-tab" aria-selected={tab === "packaging"} onClick={() => setTab("packaging")}>
          <Gift size={14} />
          <span>Packaging ({packaging.length})</span>
        </button>
        <button type="button" role="tab" className="adm-tab" aria-selected={tab === "portfolio"} onClick={() => setTab("portfolio")}>
          <ImageIcon size={14} />
          <span>Portfolio ({portfolio.length})</span>
        </button>
        <button type="button" role="tab" className="adm-tab" aria-selected={tab === "cms"} onClick={() => setTab("cms")}>
          <BookOpen size={14} />
          <span>CMS Pages ({cmsPages.length})</span>
        </button>
      </div>

      {/* TAB 1: PACKAGING OPTIONS */}
      {tab === "packaging" && (
        <div className="adm-grid-2">
          <div className="adm-card" style={{ display: "grid", gap: 12, alignContent: "start" }}>
            <h2 className="adm-h2">Active Wrapping Options</h2>
            {packaging.map((item) => (
              <div key={item.id} className="adm-quote-box" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>
                  <strong style={{ fontFamily: "var(--cq-serif)" }}>{item.name}</strong> &middot;{" "}
                  <span>{Number.parseFloat(item.price) === 0 ? "Complimentary" : formatInr(item.price)}</span>
                  <div className="adm-muted">{item.description}</div>
                </div>
                <button type="button" className="adm-btn adm-btn--sm adm-btn--danger" disabled={busy} onClick={() => void handleDeletePackaging(item)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>

          <form className="adm-card" onSubmit={handleCreatePackaging} style={{ display: "grid", gap: 14, alignContent: "start" }}>
            <h2 className="adm-h2">Add Packaging Option</h2>
            <div className="adm-field">
              <label className="adm-label">Option Name</label>
              <input className="adm-input" required placeholder="Cotton Tote & Wax Seal" value={pkgName} onChange={(e) => setPkgName(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Description</label>
              <textarea rows={3} className="adm-textarea" required value={pkgDesc} onChange={(e) => setPkgDesc(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Price (INR, 0.00 for complimentary)</label>
              <input className="adm-input" required value={pkgPrice} onChange={(e) => setPkgPrice(e.target.value)} />
            </div>
            <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy}>
              <Plus size={13} />
              <span>Save Packaging Option</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: PORTFOLIO ARCHIVE */}
      {tab === "portfolio" && (
        <div className="adm-grid-2">
          <div className="adm-card" style={{ display: "grid", gap: 12, alignContent: "start" }}>
            <h2 className="adm-h2">Published Archive Pieces</h2>
            {portfolio.map((item) => (
              <div key={item.id} className="adm-quote-box" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                <div>
                  <strong style={{ fontFamily: "var(--cq-serif)" }}>{item.title}</strong>
                  <div className="adm-muted">/{item.slug}</div>
                  <p style={{ margin: "6px 0 0", fontSize: 13.5 }}>{item.description}</p>
                </div>
                <button type="button" className="adm-btn adm-btn--sm adm-btn--danger" disabled={busy} onClick={() => void handleDeletePortfolio(item)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>

          <form className="adm-card" onSubmit={handleCreatePortfolio} style={{ display: "grid", gap: 14, alignContent: "start" }}>
            <h2 className="adm-h2">Add Portfolio Entry</h2>
            <div className="adm-field">
              <label className="adm-label">Title</label>
              <input className="adm-input" required value={portTitle} onChange={(e) => setPortTitle(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Slug</label>
              <input className="adm-input" required placeholder="custom-floral-monogram" value={portSlug} onChange={(e) => setPortSlug(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Description</label>
              <textarea rows={3} className="adm-textarea" required value={portDesc} onChange={(e) => setPortDesc(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">R2 Image Key</label>
              <input className="adm-input" required style={{ fontFamily: "var(--cq-mono)" }} value={portImageKey} onChange={(e) => setPortImageKey(e.target.value)} />
            </div>
            <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy}>
              <Plus size={13} />
              <span>Publish Portfolio Item</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: CMS PAGES */}
      {tab === "cms" && (
        <div className="adm-grid-2">
          <div className="adm-card" style={{ display: "grid", gap: 12, alignContent: "start" }}>
            <h2 className="adm-h2">Editorial Pages</h2>
            {cmsPages.length === 0 ? (
              <p className="adm-muted" style={{ margin: 0 }}>Create or edit pages such as care-guide and policies.</p>
            ) : (
              cmsPages.map((pg) => (
                <div key={pg.id} className="adm-quote-box" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div>
                    <strong style={{ fontFamily: "var(--cq-serif)" }}>{pg.title}</strong>
                    <div className="adm-muted">/cms/{pg.slug}</div>
                  </div>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => {
                      setCmsEditId(pg.id);
                      setCmsEditUpdatedAt(pg.updatedAt);
                      setCmsSlug(pg.slug);
                      setCmsTitle(pg.title);
                      setCmsBody(pg.bodyHtmlSanitized);
                    }}
                  >
                    Edit
                  </button>
                </div>
              ))
            )}
          </div>

          <form className="adm-card" onSubmit={handleSaveCms} style={{ display: "grid", gap: 14, alignContent: "start" }}>
            <h2 className="adm-h2">{cmsEditId ? `Edit /cms/${cmsSlug}` : "Create CMS Page"}</h2>
            {!cmsEditId && (
              <div className="adm-field">
                <label className="adm-label">Slug</label>
                <input className="adm-input" required placeholder="shipping-guide" value={cmsSlug} onChange={(e) => setCmsSlug(e.target.value)} />
              </div>
            )}
            <div className="adm-field">
              <label className="adm-label">Page Title</label>
              <input className="adm-input" required value={cmsTitle} onChange={(e) => setCmsTitle(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">HTML Content (Sanitized Server-Side)</label>
              <textarea rows={7} className="adm-textarea" required style={{ fontFamily: "var(--cq-mono)", fontSize: 13 }} value={cmsBody} onChange={(e) => setCmsBody(e.target.value)} />
            </div>
            <div className="adm-inline-row">
              <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy}>
                <Save size={13} />
                <span>{cmsEditId ? "Update Page" : "Create Page"}</span>
              </button>
              {cmsEditId && (
                <button
                  type="button"
                  className="adm-btn adm-btn--sm"
                  onClick={() => {
                    setCmsEditId(null);
                    setCmsSlug("");
                    setCmsTitle("");
                    setCmsBody("");
                  }}
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </AdminShell>
  );
}