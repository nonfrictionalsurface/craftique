-- ============================================================================
-- A. SEQUENCES & AUTOMATIC HUMAN-READABLE NUMBERS
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS crq_order_seq START 1;
CREATE SEQUENCE IF NOT EXISTS crq_quote_seq START 1;

CREATE OR REPLACE FUNCTION assign_order_number() RETURNS TRIGGER AS $$
BEGIN
    IF NEW."orderNumber" IS NULL OR NEW."orderNumber" = '' THEN
        NEW."orderNumber" := 'CRQ-ORD-' || LPAD(nextval('crq_order_seq')::text, 6, '0');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_assign_order_number
BEFORE INSERT ON "Order"
FOR EACH ROW EXECUTE FUNCTION assign_order_number();

CREATE OR REPLACE FUNCTION assign_quote_number() RETURNS TRIGGER AS $$
BEGIN
    IF NEW."quoteNumber" IS NULL OR NEW."quoteNumber" = '' THEN
        NEW."quoteNumber" := 'CRQ-QTE-' || LPAD(nextval('crq_quote_seq')::text, 6, '0');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_assign_quote_number
BEFORE INSERT ON "Quote"
FOR EACH ROW EXECUTE FUNCTION assign_quote_number();

-- ============================================================================
-- B. CHECK CONSTRAINTS (Data Integrity & Math Invariants)
-- ============================================================================
ALTER TABLE "Customer" ADD CONSTRAINT chk_customer_email_lower CHECK ("email" = LOWER("email"));
ALTER TABLE "Admin" ADD CONSTRAINT chk_admin_email_lower CHECK ("email" = LOWER("email"));
ALTER TABLE "Variant" ADD CONSTRAINT chk_variant_inventory_nonneg CHECK ("inventoryCount" >= 0);
ALTER TABLE "Variant" ADD CONSTRAINT chk_variant_price_pos CHECK ("price" > 0);
ALTER TABLE "PackagingOption" ADD CONSTRAINT chk_packaging_price_nonneg CHECK ("price" >= 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT chk_order_item_qty_pos CHECK ("quantity" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT chk_payment_amount_pos CHECK ("amount" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT chk_payment_xor_target CHECK (("orderId" IS NOT NULL) <> ("quoteId" IS NOT NULL));
ALTER TABLE "Payment" ADD CONSTRAINT chk_payment_succeeded_tx CHECK ("status" <> 'SUCCEEDED' OR "gatewayTxId" IS NOT NULL);
ALTER TABLE "Refund" ADD CONSTRAINT chk_refund_amount_pos CHECK ("amount" > 0);
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_total_pos CHECK ("totalAmount" > 0);
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_deposit_pct CHECK ("depositPct" BETWEEN 10 AND 100);
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_tax_math CHECK ("subtotalAmount" + "taxAmount" = "totalAmount");
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_deposit_math CHECK ("depositAmount" + "balanceAmount" = "totalAmount");
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_terms_accepted CHECK (
    "status" NOT IN ('ACCEPTED', 'DEPOSIT_PAID', 'IN_PRODUCTION', 'FINAL_PAYMENT_PENDING', 'COMPLETED')
    OR ("acceptedNonRefundableTerms" = true AND "acceptedAt" IS NOT NULL)
);
ALTER TABLE "QuoteRevision" ADD CONSTRAINT chk_quote_rev_num_pos CHECK ("revisionNumber" >= 1);
ALTER TABLE "ThemeSetting" ADD CONSTRAINT chk_theme_singleton CHECK ("id" = 'ACTIVE_THEME');
ALTER TABLE "PopupCampaign" ADD CONSTRAINT chk_popup_schedule CHECK ("endsAt" IS NULL OR "startsAt" IS NULL OR "endsAt" > "startsAt");
ALTER TABLE "PopupCampaign" ADD CONSTRAINT chk_popup_priority_nonneg CHECK ("priority" >= 0);

-- ============================================================================
-- C. PARTIAL UNIQUE INDEXES & GIN INDEXES
-- ============================================================================
CREATE UNIQUE INDEX uidx_category_active_slug ON "Category" ("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_product_active_slug ON "Product" ("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_variant_active_sku ON "Variant" ("sku") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_portfolio_active_slug ON "PortfolioItem" ("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_cms_active_slug ON "CmsPage" ("slug") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX uidx_customer_single_default_addr ON "CustomerAddress" ("customerId") WHERE "isDefault" = true;
CREATE UNIQUE INDEX uidx_custom_req_single_active_quote ON "Quote" ("requestId") WHERE "status" <> 'EXPIRED';
CREATE UNIQUE INDEX uidx_payment_one_succeeded_order ON "Payment" ("orderId") WHERE "orderId" IS NOT NULL AND "status" = 'SUCCEEDED';
CREATE UNIQUE INDEX uidx_payment_one_succeeded_quote_type ON "Payment" ("quoteId", "paymentType") WHERE "quoteId" IS NOT NULL AND "status" = 'SUCCEEDED';

CREATE INDEX idx_product_material_tags_gin ON "Product" USING GIN ("materialTags");
CREATE INDEX idx_product_specs_gin ON "Product" USING GIN ("handmadeSpecsJson" jsonb_path_ops);

-- ============================================================================
-- D. SEVEN HARDENED IMMUTABILITY & FINANCIAL TRIGGERS
-- ============================================================================

-- 1. Append-only AuditLog, InventoryHistory & QuoteRevision
CREATE OR REPLACE FUNCTION prevent_append_only_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is strictly append-only; UPDATE and DELETE are forbidden.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_audit_mutation
BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TRIGGER trg_prevent_inventory_history_mutation
BEFORE UPDATE OR DELETE ON "InventoryHistory"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TRIGGER trg_prevent_quote_revision_mutation
BEFORE UPDATE OR DELETE ON "QuoteRevision"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- 2. WebhookEvent: no DELETE; freeze ingress columns while allowing worker status updates
CREATE OR REPLACE FUNCTION protect_webhook_event() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'WebhookEvent rows cannot be deleted.';
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."gateway" <> OLD."gateway"
       OR NEW."eventType" <> OLD."eventType" OR NEW."createdAt" <> OLD."createdAt" THEN
        RAISE EXCEPTION 'WebhookEvent ingress fields are immutable.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_webhook_event
BEFORE UPDATE OR DELETE ON "WebhookEvent"
FOR EACH ROW EXECUTE FUNCTION protect_webhook_event();

-- 3. Quote two-phase financial freeze (taxRateLocked forever; all money frozen once ACCEPTED)
CREATE OR REPLACE FUNCTION protect_quote_financials() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Quote records cannot be hard-deleted.';
    END IF;
    IF NEW."taxRateLocked" <> OLD."taxRateLocked" OR NEW."quoteNumber" <> OLD."quoteNumber" THEN
        RAISE EXCEPTION 'Quote taxRateLocked and quoteNumber are immutable after creation.';
    END IF;
    IF OLD."status" NOT IN ('QUOTED', 'REVISION_REQUESTED') THEN
        IF NEW."subtotalAmount" <> OLD."subtotalAmount" OR NEW."taxAmount" <> OLD."taxAmount"
           OR NEW."totalAmount" <> OLD."totalAmount" OR NEW."depositPct" <> OLD."depositPct"
           OR NEW."depositAmount" <> OLD."depositAmount" OR NEW."balanceAmount" <> OLD."balanceAmount" THEN
            RAISE EXCEPTION 'Quote financial terms are immutable once ACCEPTED.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_quote_financials
BEFORE UPDATE OR DELETE ON "Quote"
FOR EACH ROW EXECUTE FUNCTION protect_quote_financials();

-- 4. Column-granular Order snapshot protection (allows DPDP scrub on unpaid CANCELLED only)
CREATE OR REPLACE FUNCTION protect_order_snapshots() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Order records cannot be hard-deleted.';
    END IF;
    IF OLD."status" <> 'PENDING' THEN
        IF NEW."orderNumber" <> OLD."orderNumber" OR NEW."customerId" <> OLD."customerId"
           OR NEW."subtotalAmount" <> OLD."subtotalAmount" OR NEW."taxRateLocked" <> OLD."taxRateLocked"
           OR NEW."taxAmount" <> OLD."taxAmount" OR NEW."totalAmount" <> OLD."totalAmount"
           OR NEW."packagingPriceSnapshot" <> OLD."packagingPriceSnapshot"
           OR NEW."packagingNameSnapshot" IS DISTINCT FROM OLD."packagingNameSnapshot" THEN
            RAISE EXCEPTION 'Order financial snapshots are immutable after leaving PENDING.';
        END IF;
        IF OLD."status" <> 'CANCELLED' THEN
            IF NEW."customerEmailSnapshot" <> OLD."customerEmailSnapshot"
               OR NEW."shippingAddressJson" <> OLD."shippingAddressJson" THEN
                RAISE EXCEPTION 'Tax-ledger Order address/email snapshots are immutable.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_order_snapshots
BEFORE UPDATE OR DELETE ON "Order"
FOR EACH ROW EXECUTE FUNCTION protect_order_snapshots();

-- 5. OrderItem freeze once parent Order leaves PENDING
CREATE OR REPLACE FUNCTION protect_paid_order_items() RETURNS TRIGGER AS $$
DECLARE
    parent_status "OrderStatus";
    target_order_id UUID;
BEGIN
    target_order_id := COALESCE(NEW."orderId", OLD."orderId");
    SELECT "status" INTO parent_status FROM "Order" WHERE "id" = target_order_id;
    IF parent_status <> 'PENDING' THEN
        RAISE EXCEPTION 'OrderItem rows cannot be inserted, updated, or deleted after Order leaves PENDING.';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_paid_order_items
BEFORE INSERT OR UPDATE OR DELETE ON "OrderItem"
FOR EACH ROW EXECUTE FUNCTION protect_paid_order_items();

-- 6. Prevent cumulative refunds exceeding original Payment.amount
CREATE OR REPLACE FUNCTION prevent_over_refund() RETURNS TRIGGER AS $$
DECLARE
    paid_amount DECIMAL(10, 2);
    existing_refunds DECIMAL(10, 2);
BEGIN
    SELECT "amount" INTO paid_amount FROM "Payment" WHERE "id" = NEW."paymentId" FOR UPDATE;
    SELECT COALESCE(SUM("amount"), 0) INTO existing_refunds
      FROM "Refund"
     WHERE "paymentId" = NEW."paymentId"
       AND "status" <> 'FAILED'
       AND "id" <> COALESCE(NEW."id", '00000000-0000-0000-0000-000000000000'::uuid);
    IF existing_refunds + NEW."amount" > paid_amount THEN
        RAISE EXCEPTION 'Cumulative refunds (% + %) exceed Payment amount (%).',
            existing_refunds, NEW."amount", paid_amount;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_over_refund
BEFORE INSERT OR UPDATE ON "Refund"
FOR EACH ROW EXECUTE FUNCTION prevent_over_refund();

-- ============================================================================
-- E. DEFENSIVE LEAST-PRIVILEGE GRANTS FOR craftique_app (DML + SEQUENCES ONLY)
-- ============================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'craftique_app') THEN
        GRANT USAGE ON SCHEMA public TO craftique_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO craftique_app;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO craftique_app;
    END IF;
END
$$;