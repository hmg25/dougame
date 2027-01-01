export function formatCount(n: number | undefined): string {
  const value = Math.max(0, Math.floor(n || 0));
  if (value >= 10000) return `${(value / 10000).toFixed(1)}w`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

export function formatOrientation(orientation: 'portrait' | 'landscape'): string {
  return orientation === 'landscape' ? '横屏' : '竖屏';
}

export function formatLicense(license: string | undefined): string {
  if (!license || license === 'NONE' || license === 'NOASSERTION' || license === 'Unspecified') {
    return '公开源码（未声明协议）';
  }
  return license;
}

export function formatDateShort(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
