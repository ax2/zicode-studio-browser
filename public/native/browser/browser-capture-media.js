import { t } from "../studio-browser-sdk.js";
import { createBrowserImageOcr } from "./browser-image-ocr.js";
import { captureLabel, captureValue, setCaptureName } from "./browser-capture-language.js";

function metadataFields(metadata = {}) {
  return [
    ["Page language", metadata.language],
    ["Page description", metadata.description],
    ["Declared canonical address", metadata.canonicalUrl],
  ].filter(([, value]) => value);
}

export function pageMetadataRows(metadata) {
  return metadataFields(metadata).map(([key, value]) => [t(key), value]);
}

function imageDetails({ width, height, url }) {
  return [`${width} × ${height}`, url].filter(Boolean).join(" — ");
}

export function pageImageDescription(image) {
  return `${image.alt || t("No alternative text")} — ${imageDetails(image)}`;
}

export function hasImageLocator(image) {
  return Boolean(image.url && image.locator);
}

export function createBrowserCaptureImageList(images, recognizeImage, reviewImage) {
  const recognitions = [];
  const list = document.createElement("ul"); setCaptureName(list, "Page images");
  for (const image of images) {
    const item = document.createElement("li");
    item.append(image.alt ? captureValue(image.alt) : captureLabel("No alternative text"), " — ", captureValue(imageDetails(image)));
    const located = hasImageLocator(image);
    if (recognizeImage && located) {
      const recognition = createBrowserImageOcr(image, recognizeImage);
      item.append(recognition.element);
      recognitions.push(recognition);
    }
    if (reviewImage && located) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ui-button ui-button--secondary ui-button--sm";
      button.dataset.i18nText = "Preview image for AI";
      button.textContent = t("Preview image for AI");
      button.addEventListener("click", () => void reviewImage(image));
      const action = document.createElement("div");
      action.append(button);
      item.append(action);
    }
    list.append(item);
  }
  return { element: list, imageText: () => recognitions.map(recognition => recognition.attachment()).filter(Boolean) };
}

export function createBrowserCaptureMedia(page, recognizeImage, reviewImage) {
  const images = page.images ?? [];
  const recognizePageImage = recognizeImage && ((image, language) => recognizeImage(image, undefined, language));
  const imageList = createBrowserCaptureImageList(images, recognizePageImage, reviewImage);
  const { imageText } = imageList;
  const metadata = metadataFields(page.metadata);
  const include = document.createElement("input"); include.type = "checkbox";
  if (!images.length && !metadata.length && !page.imagesTruncated) return { include, imageText };

  const element = document.createElement("details"); element.className = "browser-capture-media";
  const summary = captureLabel("Page images and details", "summary");
  element.append(summary);
  if (images.length || metadata.length) {
    const label = document.createElement("label");
    label.append(include, captureLabel("Include these details in the page note or chat draft"));
    const scroll = document.createElement("div"); scroll.className = "browser-capture-media-scroll";
    scroll.tabIndex = 0; scroll.setAttribute("role", "region"); setCaptureName(scroll, "Page images and details");
    if (metadata.length) {
      const list = document.createElement("dl");
      for (const [key, value] of metadata) list.append(captureLabel(key, "dt"), captureValue(value, "dd"));
      scroll.append(list);
    }
    if (images.length) scroll.append(imageList.element);
    element.append(label, scroll);
  }
  if (page.imagesTruncated) {
    element.append(captureLabel("Only some loaded images are shown.", "p"));
  }
  return { include, element, imageText };
}
