import { useId } from 'react'

export function InfoTip({ text, warning = false }: { readonly text: string; readonly warning?: boolean }) {
  const id = useId()
  return <span className={`info-tip${warning ? ' info-tip-warning' : ''}`} tabIndex={0} aria-describedby={id} title={text}>
    ⓘ<span className="info-tip-content" role="tooltip" id={id}>{text}</span>
  </span>
}
