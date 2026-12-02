export function InfoTip({ text, warning = false }: { readonly text: string; readonly warning?: boolean }) {
  return <span className={`info-tip${warning ? ' info-tip-warning' : ''}`} tabIndex={0} aria-label={text} title={text}>ⓘ</span>
}
