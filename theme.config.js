/**
 * ألوان ونس من دليل الهوية البصرية v1.0 (نوفمبر 2026).
 * داكن: خلفية #000000 · سطح #121216 · سطح ثاني #1B1B22 · حدود #2A2A33 · نص #FFFFFF · ثانوي #9A9AA6 · ذهبي #F2C85B
 * فاتح: خلفية #FFFFFF · سطح #FFFFFF · سطح ثاني #F3F3F6 · حدود #D9D9DF · نص #000000 · ثانوي #6B6B76 · ذهبي للنص #8A6A12
 * @type {const}
 */
const themeColors = {
  primary: { light: '#F2C85B', dark: '#F2C85B' },
  background: { light: '#FFFFFF', dark: '#000000' },
  surface: { light: '#F4F4F7', dark: '#121218' },
  foreground: { light: '#000000', dark: '#FFFFFF' },
  muted: { light: '#4A4A55', dark: '#9B9BA8' },
  border: { light: '#DCDCE4', dark: '#2B2B35' },
  success: { light: '#5BC98A', dark: '#5BC98A' },
  warning: { light: '#E8A25A', dark: '#E8A25A' },
  error: { light: '#ED5565', dark: '#ED5565' },
  accentSoft: { light: '#F4F4F7', dark: '#2B2616' },
};

module.exports = { themeColors };
