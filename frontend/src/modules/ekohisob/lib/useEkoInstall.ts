import { useCallback, useEffect, useState } from 'react'

// EkoHisob'ni kompyuter/telefonga alohida ilova sifatida o'rnatish.
// Manifest index.html dagi skriptda /ekohisob yo'li uchun almashtiriladi; bu hook esa
// AutoHisob ichidan SPA orqali o'tilganda ham manifestni almashtiradi va chiqishda qaytaradi.

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

declare global {
  interface Window { __ekoInstallPrompt?: InstallPromptEvent | null }
}

const EKO_MANIFEST = '/ekohisob-manifest.json'
const EKO_THEME = '#15803d'

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true
}

export function useEkoInstall() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(
    () => (isStandalone() ? null : window.__ekoInstallPrompt ?? null),
  )

  // Manifest + rang: EkoHisob ichida — EkoHisob, chiqqanda — avvalgisi
  useEffect(() => {
    const link = document.getElementById('app-manifest')
    const meta = document.querySelector('meta[name="theme-color"]')
    const prevHref = link?.getAttribute('href') ?? null
    const prevTheme = meta?.getAttribute('content') ?? null
    link?.setAttribute('href', EKO_MANIFEST)
    meta?.setAttribute('content', EKO_THEME)
    return () => {
      if (link && prevHref && prevHref !== EKO_MANIFEST) link.setAttribute('href', prevHref)
      if (meta && prevTheme && prevTheme !== EKO_THEME) meta.setAttribute('content', prevTheme)
    }
  }, [])

  useEffect(() => {
    if (isStandalone()) return
    const onReady = () => setPrompt(window.__ekoInstallPrompt ?? null)
    // index.html skripti ushlamagan holat (AutoHisob'dan SPA orqali kelinganda)
    const onPrompt = (e: Event) => {
      e.preventDefault()
      window.__ekoInstallPrompt = e as InstallPromptEvent
      setPrompt(e as InstallPromptEvent)
    }
    const onInstalled = () => { window.__ekoInstallPrompt = null; setPrompt(null) }
    window.addEventListener('eko-installable', onReady)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('eko-installable', onReady)
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const install = useCallback(async () => {
    if (!prompt) return
    await prompt.prompt()
    const { outcome } = await prompt.userChoice
    // Taklif bir martalik — natijadan qat'i nazar qayta ishlatib bo'lmaydi
    window.__ekoInstallPrompt = null
    setPrompt(null)
    return outcome
  }, [prompt])

  return { canInstall: !!prompt, install }
}
