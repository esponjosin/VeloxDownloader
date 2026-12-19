import React from 'react';
import '@pages/panel/Panel.css';
import { useI18n } from '@src/useI18n';

export default function Panel() {
  const { t } = useI18n();
  return (
    <div className="container">
      <h1>{t('panel.title')}</h1>
    </div>
  );
}
