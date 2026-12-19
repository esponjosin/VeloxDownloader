import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import en from './locales/en.json'
import es from './locales/es.json'

function detectLanguage(): 'en' | 'es' {
  const saved = localStorage.getItem('velox_installer_lang')
  if (saved === 'en' || saved === 'es') return saved
  const system = (navigator.language || 'en').toLowerCase()
  return system.startsWith('es') ? 'es' : 'en'
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    es: { translation: es },
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

i18n.on('languageChanged', (lng) => {
  localStorage.setItem('velox_installer_lang', lng)
  document.documentElement.lang = lng
})

document.documentElement.lang = i18n.language

export default i18n
