import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { Modal } from '../../components/Modal/Modal'
import { Button } from '../../components/Button/Button'

type Confirmation = { title: string; message: string; confirmLabel: string; danger?: boolean }
type Ask = (options: Confirmation) => Promise<boolean>

/** The same ETRA dialog for explicit destructive actions and unsaved navigation. */
export function useGuidanceConfirmation() {
  const [request, setRequest] = useState<Confirmation | null>(null)
  const resolver = useRef<((accepted: boolean) => void) | null>(null)
  const messageId = useId()
  const finish = useCallback((accepted: boolean) => {
    const resolve = resolver.current
    resolver.current = null
    setRequest(null)
    resolve?.(accepted)
  }, [])
  const confirm = useCallback<Ask>((options) => {
    if (resolver.current) return Promise.resolve(false)
    return new Promise(resolve => { resolver.current = resolve; setRequest(options) })
  }, [])
  useEffect(() => () => { resolver.current?.(false); resolver.current = null }, [])
  const dialog = <Modal open={request !== null} title={request?.title} onClose={() => finish(false)} footer={<>
    <Button variant="secondary" onClick={() => finish(false)}>إلغاء والبقاء</Button>
    <Button variant={request?.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>{request?.confirmLabel}</Button>
  </>}><p id={messageId}>{request?.message}</p></Modal>
  return { confirm, dialog }
}

/** SPA links/back need a router blocker; closing/reloading the tab needs beforeunload. */
export function useGuidanceNavigationGuard(dirty: boolean, confirm: Ask) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (
    currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search
  ))
  const latest = useRef(blocker)
  const pending = useRef<string | null>(null)
  useEffect(() => {
    latest.current = blocker
    if (blocker.state !== 'blocked' || pending.current === blocker.location.key) return
    const key = blocker.location.key
    pending.current = key
    void confirm({ title: 'تعديلات غير محفوظة', message: 'لديك تعديلات لم تُحفظ. ابقَ في الصفحة لحفظها، أو غادر وتجاهل هذه التعديلات.', confirmLabel: 'غادر دون حفظ', danger: true }).then(accepted => {
      pending.current = null
      const current = latest.current
      if (current.state === 'blocked' && current.location.key === key) {
        if (accepted) current.proceed()
        else current.reset()
      }
    })
  }, [blocker, confirm])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
