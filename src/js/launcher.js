;(function () {
    'use strict'

    const LAUNCHER_ID = '__pm-launcher-root__'

    // Guard: only inject once
    if (document.getElementById(LAUNCHER_ID)) return

    const api = typeof browser !== 'undefined' ? browser : chrome
    const popupUrl = api.runtime.getURL('popup.html')

    // ── Root host element ─────────────────────────────────────────────────────
    const host = document.createElement('div')
    host.id = LAUNCHER_ID
    host.style.cssText = [
        'position: fixed',
        'bottom: 24px',
        'right: 24px',
        'z-index: 2147483647',
        'display: block',
        'pointer-events: none',
        'font-family: sans-serif',
    ].join(';')
    document.documentElement.appendChild(host)

    // ── Shadow DOM (isolates styles from the host page) ───────────────────────
    const shadow = host.attachShadow({ mode: 'closed' })

    // ── Styles inside shadow ──────────────────────────────────────────────────
    const style = document.createElement('style')
    style.textContent = `
        *,
        *::before,
        *::after {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        /* ── Floating button ── */
        @keyframes pmFadeIn {
            from {
                opacity: 0;
                transform: translateY(6px);
            }
            to {
                opacity: 1;
                transform: translateY(0);
            }
        }

        #pm-launch-btn {
            pointer-events: all;
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 10px 18px;
            background: #ffffff;
            color: #ffffff;
            border: none;
            border-radius: 999px;
            font-size: 13px;
            font-weight: 700;
            font-family: "Plus Jakarta Sans", "Segoe UI", sans-serif;
            letter-spacing: -0.01em;
            cursor: pointer;
            box-shadow: 0 4px 20px rgba(73, 73, 73, 0.45), 0 2px 6px rgba(0, 0, 0, 0.18);
            transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
            white-space: nowrap;
            user-select: none;

            /* Hidden initially, then fades in after 5s */
            opacity: 0;
            animation: pmFadeIn 0.3s ease-out 3s both;
        }

        #pm-launch-btn .pm-icon {
            width: 18px;
            height: 18px;
            background: rgba(255,255,255,0);
            border-radius: 5px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 10px;
            font-weight: 900;
            flex-shrink: 0;
        }

        /* ── Full-screen overlay ── */
        #pm-overlay {
            pointer-events: all;
            position: fixed;
            inset: 0;
            z-index: 2147483646;
            display: flex;
            flex-direction: column;
            background: rgba(0, 0, 0, 0.6);
            backdrop-filter: blur(4px);
            -webkit-backdrop-filter: blur(4px);
            opacity: 0;
            visibility: hidden;
            transition: opacity 0.25s ease, visibility 0.25s ease;
        }

        #pm-overlay.pm-open {
            opacity: 1;
            visibility: visible;
        }

        /* ── App frame container ── */
        #pm-frame-wrap {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: stretch;
            justify-content: center;
            padding: 0;
        }

        #pm-iframe {
            width: 100%;
            height: 100%;
            border: none;
            display: block;
            border-radius: 0;
            transform: translateY(20px);
            opacity: 0;
            transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.3s ease;
        }

        #pm-overlay.pm-open #pm-iframe {
            transform: translateY(0);
            opacity: 1;
        }

        /* ── Close button (top-right of overlay) ── */
        #pm-close-btn {
            position: absolute;
            top: 16px;
            right: 16px;
            width: 36px;
            height: 36px;
            border-radius: 50%;
            background: rgba(255,255,255,0.15);
            border: 1px solid rgba(255,255,255,0.25);
            color: #fff;
            font-size: 18px;
            line-height: 1;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: background 0.15s ease;
            z-index: 10;
            backdrop-filter: blur(4px);
        }

        #pm-close-btn:hover {
            background: rgba(255,255,255,0.25);
        }
    `
    shadow.appendChild(style)

    // ── Floating launch button ────────────────────────────────────────────────
    const launchBtn = document.createElement('button')
    launchBtn.id = 'pm-launch-btn'
    launchBtn.innerHTML = `<img src="${chrome.runtime.getURL('src/icons/icon128.png')}" alt="PM" class="pm-icon" />`
    shadow.appendChild(launchBtn)

    // ── Overlay ───────────────────────────────────────────────────────────────
    const overlay = document.createElement('div')
    overlay.id = 'pm-overlay'

    const closeBtn = document.createElement('button')
    closeBtn.id = 'pm-close-btn'
    closeBtn.setAttribute('aria-label', 'Close Patient Mapper')
    closeBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M1 1L13 13M13 1L1 13" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        </svg>
    `
    overlay.appendChild(closeBtn)

    const frameWrap = document.createElement('div')
    frameWrap.id = 'pm-frame-wrap'

    // Iframe is created lazily on first open to avoid loading the full app before needed
    let iframe = null
    const ensureIframe = () => {
        if (iframe) return
        iframe = document.createElement('iframe')
        iframe.id = 'pm-iframe'
        iframe.src = popupUrl
        iframe.setAttribute('allowfullscreen', '')
        frameWrap.appendChild(iframe)
    }

    overlay.appendChild(frameWrap)
    shadow.appendChild(overlay)

    // ── Helpers ───────────────────────────────────────────────────────────────
    const openOverlay = () => {
        ensureIframe()
        overlay.classList.add('pm-open')
        document.documentElement.style.overflow = 'hidden'
        host.style.pointerEvents = 'none' // let overlay handle its own events
        launchBtn.style.visibility = 'hidden'
    }

    const closeOverlay = () => {
        overlay.classList.remove('pm-open')
        document.documentElement.style.overflow = ''
        launchBtn.style.visibility = 'visible'
    }

    // ── Event listeners ───────────────────────────────────────────────────────
    launchBtn.addEventListener('click', openOverlay)
    closeBtn.addEventListener('click', closeOverlay)

    // Click on the dark backdrop (not the app) closes it
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeOverlay()
    })

    // Escape key closes
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlay.classList.contains('pm-open')) {
            closeOverlay()
        }
    })

    // ── Respond to toolbar icon click from background.js ─────────────────────
    api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (message?.type === 'PM_TOGGLE_OVERLAY') {
            if (overlay.classList.contains('pm-open')) {
                closeOverlay()
            } else {
                openOverlay()
            }
            sendResponse({ ok: true })
        }
    })
})()
