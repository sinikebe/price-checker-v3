// @ts-check
/* The header may wrap onto a second line on a narrow window or with large text. What sits right under
 * it needs its real height: this keeps --header-h equal to it. */
const header = document.querySelector(".site-header");
if (header instanceof HTMLElement) {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`);
  }).observe(header);
}
