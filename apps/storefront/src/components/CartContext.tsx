"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { clientApi } from "@/lib/api";
import type { CartState } from "@/lib/types";

interface CartContextValue {
  cart: CartState;
  loading: boolean;
  toastMessage: string | null;
  refreshCart: () => Promise<void>;
  addToBasket: (variantId: string, quantity?: number) => Promise<void>;
  updateQuantity: (variantId: string, quantity: number) => Promise<void>;
  removeItem: (variantId: string) => Promise<void>;
  showToast: (msg: string) => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartState>({ items: [], itemCount: 0 });
  const [loading, setLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const res = await clientApi<CartState>("/cart");
      setCart(res.data);
    } catch {
      // Non-fatal if API offline during initial load
    }
  }, []);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const addToBasket = useCallback(
    async (variantId: string, quantity = 1) => {
      setLoading(true);
      try {
        const res = await clientApi<CartState>("/cart/items", {
          method: "POST",
          body: JSON.stringify({ variantId, quantity }),
        });
        setCart(res.data);
        showToast("Added to your basket.");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not add item.");
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  const updateQuantity = useCallback(
    async (variantId: string, quantity: number) => {
      setLoading(true);
      try {
        const res = await clientApi<CartState>(`/cart/items/${variantId}`, {
          method: "PUT",
          body: JSON.stringify({ quantity }),
        });
        setCart(res.data);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not update quantity.");
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  const removeItem = useCallback(async (variantId: string) => {
    setLoading(true);
    try {
      const res = await clientApi<CartState>(`/cart/items/${variantId}`, {
        method: "DELETE",
      });
      setCart(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <CartContext.Provider
      value={{
        cart,
        loading,
        toastMessage,
        refreshCart,
        addToBasket,
        updateQuantity,
        removeItem,
        showToast,
      }}
    >
      {children}
      {toastMessage && (
        <div className="cq-toast" role="status" aria-live="polite">
          <span className="cq-toast-dot" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}