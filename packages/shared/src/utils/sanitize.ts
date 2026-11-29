import DOMPurify from "isomorphic-dompurify";

const SAFE_CMS_HREF_RE = /^(?:https:\/\/[^\s]+|\/(?!\/)[^\s\\]*)$/i;

/**
 * POPUP_SANITIZE_PROFILE (09 §4):
 * Strips <a> tags completely so Creative Popups cannot bypass relative-only primaryCtaPath.
 * Also strips style, class, id, svg, iframe, form, and data-* attributes.
 */
export function sanitizePopupHtml(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: ["p", "br", "strong", "em"],
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false,
  }).trim();
}

/**
 * CMS_SANITIZE_PROFILE (09 §4):
 * Permits structured editorial markup + safe https:// or relative / links with rel="noopener noreferrer".
 */
export function sanitizeCmsHtml(rawHtml: string): string {
  const hook = (node: Element) => {
    if (node.tagName === "A") {
      const href = node.getAttribute("href") ?? "";
      if (!SAFE_CMS_HREF_RE.test(href)) {
        node.removeAttribute("href");
      } else {
        node.setAttribute("rel", "noopener noreferrer");
        if (href.startsWith("https://")) {
          node.setAttribute("target", "_blank");
        } else {
          node.removeAttribute("target");
        }
      }
    }
  };

  DOMPurify.addHook("afterSanitizeAttributes", hook);
  try {
    return DOMPurify.sanitize(rawHtml, {
      ALLOWED_TAGS: ["p", "br", "strong", "em", "ul", "ol", "li", "a", "h2", "h3", "blockquote"],
      ALLOWED_ATTR: ["href", "rel", "target"],
      ALLOW_DATA_ATTR: false,
    }).trim();
  } finally {
    DOMPurify.removeHook("afterSanitizeAttributes");
  }
}