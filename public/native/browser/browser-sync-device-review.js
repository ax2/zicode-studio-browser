import { randomId } from "../studio-browser-sdk.js";

export function createSyncDeviceReview({ peerProfileId, peerFingerprint, kind }, node, button) {
  function literal(value) {
    const code = node("code");
    code.setAttribute("translate", "no");
    code.textContent = value;
    return code;
  }
  const profile = literal(peerProfileId);
  const fingerprint = literal(peerFingerprint);
  fingerprint.id = `browser-sync-fingerprint-${randomId()}`;
  const device = node("div");
  device.className = "browser-sync-device";
  device.append(node("span", "Other device's fingerprint"), fingerprint);
  const text = node("label", kind === "revoke"
    ? "I reviewed the displayed fingerprint and want to revoke this pairing on this device."
    : "I verified this complete fingerprint with the other device.");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("aria-describedby", fingerprint.id);
  text.prepend(input);

  function appendConfirmation(section, actions, bookmarks) {
    let start = input;
    if (bookmarks) {
      // The list can span many screens. Move focus without checking or submitting anything.
      const heading = section.querySelector("h3");
      heading.tabIndex = -1;
      heading.onfocus = () => heading.scrollIntoView?.({ block: "start" });
      const jump = button("Review device fingerprint", () => {
        input.focus({ preventScroll: true });
        input.scrollIntoView?.({ block: "center" });
      });
      jump.classList.add("browser-sync-review-jump");
      profile.after(jump);
      section.append(button("Back to bookmark review", () => heading.focus()));
      start = heading;
    }
    section.append(device, text, actions);
    return start;
  }

  return { code: profile, input, appendConfirmation };
}
