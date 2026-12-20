import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import en from './locales/en/translation.json'
import es from './locales/es/translation.json'

const savedLang = localStorage.getItem('velox_lang') || 'en'

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
  lng: savedLang,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

i18n.on('languageChanged', (lng) => {
  localStorage.setItem('velox_lang', lng)
})

/**
 * Persist the language to the backend config and apply it to the UI.
 */
export async function persistLanguage(newLng: string): Promise<void> {
  await invoke('update_config', { key: 'language', value: newLng })
  await i18n.changeLanguage(newLng)
}

/**
 * Pause active downloads and rebuild the tray menu with the persisted language.
 */
export async function applyTrayLanguage(): Promise<void> {
  await invoke('apply_tray_language')
}

export default i18n
