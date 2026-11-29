import React from "react";
import { Info } from "lucide-react";

export type DemoNoticeVariant = "signup" | "payment";

interface DemoNoticeProps {
  variant: DemoNoticeVariant;
  className?: string;
}

const COPY: Record<
  DemoNoticeVariant,
  { pill: string; title: string; text: string }
> = {
  signup: {
    pill: "Demo Environment",
    title: "No actual signup or real account is created",
    text: "This storefront is a live portfolio demo. No real registration, email verification, or personal data processing takes place — feel free to test with sample details.",
  },
  payment: {
    pill: "Simulated Checkout",
    title: "No real money or payment charge is involved",
    text: "This checkout is for demonstration purposes only. No real money is debited, no live payment gateway is charged, and no physical items will be shipped.",
  },
};

export function DemoNotice({ variant, className = "" }: DemoNoticeProps) {
  const content = COPY[variant];

  return (
    <aside
      className={`cq-demo-notice ${className}`.trim()}
      role="note"
      aria-label={content.pill}
    >
      <span className="cq-demo-notice__icon" aria-hidden="true">
        <Info size={16} strokeWidth={2} />
      </span>
      <div className="cq-demo-notice__body">
        <div className="cq-demo-notice__head">
          <span className="cq-demo-notice__pill">{content.pill}</span>
          <strong className="cq-demo-notice__title">{content.title}</strong>
        </div>
        <p className="cq-demo-notice__text">{content.text}</p>
      </div>
    </aside>
  );
}