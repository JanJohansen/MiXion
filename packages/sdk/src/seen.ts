/** Tells whether somebody can see an element: it is in view, and its page is not behind another one. */
export function whileSeen(element: HTMLElement, onChange: (isSeen: boolean) => void): () => void {
  const page = element.ownerDocument;
  let isInView = false;
  let told = false;
  const update = () => {
    const isSeen = isInView && !page.hidden;
    if (isSeen === told) return;
    told = isSeen;
    onChange(isSeen);
  };
  const observer = new IntersectionObserver((entries) => {
    isInView = entries.at(-1)!.isIntersecting;
    update();
  });
  observer.observe(element);
  page.addEventListener("visibilitychange", update);
  return () => {
    observer.disconnect();
    page.removeEventListener("visibilitychange", update);
  };
}
