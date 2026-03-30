chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "open-preview-window") {
    return false;
  }

  chrome.windows.create(
    {
      url: chrome.runtime.getURL("popup.html?source=selected"),
      type: "popup",
      width: 520,
      height: 860,
      focused: true
    },
    () => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      sendResponse({ ok: true });
    }
  );

  return true;
});
