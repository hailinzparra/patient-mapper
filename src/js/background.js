const api = typeof browser !== 'undefined' ? browser : chrome

/**
 * When the toolbar icon is clicked, tell the content script on the active tab
 * to open the overlay. If the content script isn't present (page not matched),
 * fall back to opening popup.html in a new tab.
 */
api.action.onClicked.addListener(async (tab) => {
    if (!tab?.id) return

    try {
        // Try to toggle the overlay via the content script
        const response = await api.tabs.sendMessage(tab.id, { type: 'PM_TOGGLE_OVERLAY' })
        if (response?.ok) return // content script handled it
    } catch (_) {
        // Content script not injected on this page — open in new tab as fallback
    }

    api.tabs.create({
        url: api.runtime.getURL('popup.html'),
    })
})

