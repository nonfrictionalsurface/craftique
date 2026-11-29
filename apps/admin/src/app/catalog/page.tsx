"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { adminApi, formatInr, toEtag } from "@/lib/admin-api";
import { AdminShell } from "@/components/AdminShell";

interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  displayOrder: number;
  updatedAt: string;
}

interface AdminVariant {
  id: string;
  sku: string;
  label: string;
  price: string;
  inventoryCount: number;
  lowStockThreshold: number;
  updatedAt: string;
}

interface AdminProduct {
  id: string;
  categoryId: string;
  title: string;
  slug: string;
  description: string;
  materialTags: string[];
  isPublished: boolean;
  updatedAt: string;
  variants: AdminVariant[];
}

export default function AdminCatalogPage() {
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");

  const [prodCatId, setProdCatId] = useState("");
  const [prodTitle, setProdTitle] = useState("");
  const [prodSlug, setProdSlug] = useState("");
  const [prodDesc, setProdDesc] = useState("");
  const [prodMaterials, setProdMaterials] = useState("linen, cotton-thread");

  const [varProductId, setVarProductId] = useState("");
  const [varSku, setVarSku] = useState("");
  const [varLabel, setVarLabel] = useState("");
  const [varPrice, setVarPrice] = useState("1500.00");
  const [varStock, setVarStock] = useState("1");

  const loadAll = useCallback(async () => {
    try {
      const [cRes, pRes] = await Promise.all([
        adminApi<AdminCategory[]>("/admin/categories"),
        adminApi<AdminProduct[]>("/admin/products"),
      ]);
      setCategories(cRes.data);
      setProducts(pRes.data);
      if (!prodCatId && cRes.data[0]) setProdCatId(cRes.data[0].id);
      if (!varProductId && pRes.data[0]) setVarProductId(pRes.data[0].id);
    } catch {
      // Handled by shell
    }
  }, [prodCatId, varProductId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi("/admin/categories", {
        method: "POST",
        body: JSON.stringify({
          name: catName.trim(),
          slug: catSlug.trim().toLowerCase(),
          displayOrder: categories.length + 1,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setCatName("");
      setCatSlug("");
      setFeedback("Category created.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const tags = prodMaterials
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const res = await adminApi("/admin/products", {
        method: "POST",
        body: JSON.stringify({
          categoryId: prodCatId,
          title: prodTitle.trim(),
          slug: prodSlug.trim().toLowerCase(),
          description: prodDesc.trim(),
          materialTags: tags,
          handmadeSpecsJson: { craft: "Handmade in small batches" },
          imageKeys: [],
          isPublished: true,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setProdTitle("");
      setProdSlug("");
      setProdDesc("");
      setFeedback("Product published to catalog.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create product.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!varProductId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/products/${varProductId}/variants`, {
        method: "POST",
        body: JSON.stringify({
          sku: varSku.trim(),
          label: varLabel.trim(),
          price: varPrice.trim(),
          inventoryCount: Number.parseInt(varStock, 10) || 1,
          lowStockThreshold: 1,
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setVarSku("");
      setVarLabel("");
      setFeedback("Variant added with initial stock log.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create variant.");
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustStock = async (variant: AdminVariant, delta: number) => {
    const nextCount = Math.max(0, variant.inventoryCount + delta);
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/variants/${variant.id}`, {
        method: "PUT",
        ifMatch: toEtag(variant.updatedAt),
        body: JSON.stringify({
          inventoryCount: nextCount,
          inventoryNote: delta > 0 ? "Studio restock" : "Manual stock adjustment",
        }),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback(`Updated ${variant.sku} stock to ${nextCount}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stock update conflict.");
    } finally {
      setBusy(false);
    }
  };

  const handleSoftDeleteProduct = async (product: AdminProduct) => {
    if (!window.confirm(`Soft-delete "${product.title}"? Its slug becomes reusable.`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminApi(`/admin/products/${product.id}`, {
        method: "DELETE",
        ifMatch: toEtag(product.updatedAt),
      });
      if (res.cacheWarning) setCacheWarning(res.cacheWarning);
      setFeedback(`Soft-deleted ${product.title}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete product.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell cacheWarning={cacheWarning} onClearWarning={() => setCacheWarning(null)}>
      <div className="adm-head">
        <div>
          <p className="adm-eyebrow">Catalog &amp; Inventory Ledger</p>
          <h1 className="adm-h1">Handcrafted Editions</h1>
        </div>
      </div>

      {error && <div className="adm-alert" style={{ marginBottom: 16 }}><span>{error}</span></div>}
      {feedback && <div className="adm-alert adm-alert--ok" style={{ marginBottom: 16 }}><span>{feedback}</span></div>}

      <div className="adm-card" style={{ marginBottom: 24 }}>
        <h2 className="adm-h2" style={{ marginBottom: 14 }}>Products &amp; Variants ({products.length})</h2>
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Piece</th>
                <th>Status</th>
                <th>Variants &amp; Stock</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong style={{ fontFamily: "var(--cq-serif)", fontSize: "1.05rem" }}>{p.title}</strong>
                    <div className="adm-muted">/{p.slug}</div>
                  </td>
                  <td>
                    <span className={p.isPublished ? "adm-badge adm-badge--ok" : "adm-badge"}>
                      {p.isPublished ? "Published" : "Draft"}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: "grid", gap: 8 }}>
                      {p.variants.map((v) => (
                        <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                          <span>
                            <strong>{v.label}</strong> ({v.sku}) — {formatInr(v.price)}
                          </span>
                          <span className={v.inventoryCount <= v.lowStockThreshold ? "adm-badge adm-badge--warn" : "adm-badge adm-badge--ok"}>
                            Stock: {v.inventoryCount}
                          </span>
                          <button type="button" className="adm-btn adm-btn--sm" disabled={busy || v.inventoryCount === 0} onClick={() => void handleAdjustStock(v, -1)}>
                            -1
                          </button>
                          <button type="button" className="adm-btn adm-btn--sm" disabled={busy} onClick={() => void handleAdjustStock(v, 1)}>
                            +1
                          </button>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td>
                    <button type="button" className="adm-btn adm-btn--sm adm-btn--danger" disabled={busy} onClick={() => void handleSoftDeleteProduct(p)}>
                      <Trash2 size={13} />
                      <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="adm-grid-3">
        <form className="adm-card" onSubmit={handleCreateCategory} style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <h2 className="adm-h2">New Category</h2>
          <div className="adm-field">
            <label className="adm-label">Name</label>
            <input className="adm-input" required value={catName} onChange={(e) => setCatName(e.target.value)} />
          </div>
          <div className="adm-field">
            <label className="adm-label">Slug</label>
            <input className="adm-input" required placeholder="linen-keepsakes" value={catSlug} onChange={(e) => setCatSlug(e.target.value)} />
          </div>
          <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy}>
            <Plus size={13} />
            <span>Add Category</span>
          </button>
        </form>

        <form className="adm-card" onSubmit={handleCreateProduct} style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <h2 className="adm-h2">New Product</h2>
          <div className="adm-field">
            <label className="adm-label">Category</label>
            <select className="adm-select" required value={prodCatId} onChange={(e) => setProdCatId(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="adm-field">
            <label className="adm-label">Title</label>
            <input className="adm-input" required value={prodTitle} onChange={(e) => setProdTitle(e.target.value)} />
          </div>
          <div className="adm-field">
            <label className="adm-label">Slug</label>
            <input className="adm-input" required placeholder="botanical-linen-hoop" value={prodSlug} onChange={(e) => setProdSlug(e.target.value)} />
          </div>
          <div className="adm-field">
            <label className="adm-label">Description</label>
            <textarea rows={2} className="adm-textarea" required value={prodDesc} onChange={(e) => setProdDesc(e.target.value)} />
          </div>
          <div className="adm-field">
            <label className="adm-label">Material Tags (comma-separated)</label>
            <input className="adm-input" value={prodMaterials} onChange={(e) => setProdMaterials(e.target.value)} />
          </div>
          <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy || !prodCatId}>
            <Plus size={13} />
            <span>Publish Product</span>
          </button>
        </form>

        <form className="adm-card" onSubmit={handleCreateVariant} style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <h2 className="adm-h2">Add Variant</h2>
          <div className="adm-field">
            <label className="adm-label">Product</label>
            <select className="adm-select" required value={varProductId} onChange={(e) => setVarProductId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          </div>
          <div className="adm-field">
            <label className="adm-label">SKU</label>
            <input className="adm-input" required placeholder="CRQ-NEW-01" value={varSku} onChange={(e) => setVarSku(e.target.value)} />
          </div>
          <div className="adm-field">
            <label className="adm-label">Edition Label</label>
            <input className="adm-input" required placeholder="8-inch Hoop" value={varLabel} onChange={(e) => setVarLabel(e.target.value)} />
          </div>
          <div className="adm-grid-2">
            <div className="adm-field">
              <label className="adm-label">Price (INR)</label>
              <input className="adm-input" required value={varPrice} onChange={(e) => setVarPrice(e.target.value)} />
            </div>
            <div className="adm-field">
              <label className="adm-label">Stock</label>
              <input className="adm-input" type="number" min={0} required value={varStock} onChange={(e) => setVarStock(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy || !varProductId}>
            <Plus size={13} />
            <span>Add Variant</span>
          </button>
        </form>
      </div>
    </AdminShell>
  );
}