'use client'

import type { ComponentType } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PresentationControls } from './PresentationControls'
import {
  getIndexForKey,
  getNextIndex,
  getPreviousIndex,
} from '../../presentation/core/navigation'
import {
  calculatePresentationScale,
  PRESENTATION_HEIGHT,
  PRESENTATION_WIDTH,
} from '../../presentation/core/scale'

export type PresentationSlide = {
  number: number
  title: string
  component: ComponentType
}

type PresentationProps = {
  slides: PresentationSlide[]
}

export function Presentation({ slides }: PresentationProps) {
  const rootRef = useRef<HTMLElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [scale, setScale] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [controlsPinnedHidden, setControlsPinnedHidden] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const updateScale = useCallback(() => {
    const padding = document.fullscreenElement ? 0 : 28
    setScale(calculatePresentationScale(window.innerWidth, window.innerHeight, padding))
  }, [])

  const showControlsTemporarily = useCallback(() => {
    if (controlsPinnedHidden) return
    setControlsVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 2600)
  }, [controlsPinnedHidden])

  const toggleFullscreen = useCallback(async () => {
    if (!document.fullscreenElement) {
      await rootRef.current?.requestFullscreen()
      return
    }
    await document.exitFullscreen()
  }, [])

  useLayoutEffect(() => {
    const padding = document.fullscreenElement ? 0 : 28
    const initialScale = calculatePresentationScale(
      window.innerWidth,
      window.innerHeight,
      padding,
    )
    if (slotRef.current) {
      slotRef.current.style.width = `${PRESENTATION_WIDTH * initialScale}px`
      slotRef.current.style.height = `${PRESENTATION_HEIGHT * initialScale}px`
    }
    if (stageRef.current) {
      stageRef.current.style.transform = `scale(${initialScale})`
    }
    const initialFrame = requestAnimationFrame(() => setScale(initialScale))
    window.addEventListener('resize', updateScale)
    return () => {
      cancelAnimationFrame(initialFrame)
      window.removeEventListener('resize', updateScale)
    }
  }, [updateScale])

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
      requestAnimationFrame(updateScale)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [updateScale])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return

      if (event.key.toLowerCase() === 'f') {
        event.preventDefault()
        void toggleFullscreen()
        return
      }

      if (event.key.toLowerCase() === 'p') {
        event.preventDefault()
        setControlsPinnedHidden((hidden) => {
          setControlsVisible(hidden)
          return !hidden
        })
        return
      }

      const result = getIndexForKey(event.key, currentIndex, slides.length)
      if (!result.handled) return
      event.preventDefault()
      setCurrentIndex(result.index)
      showControlsTemporarily()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [currentIndex, showControlsTemporarily, slides.length, toggleFullscreen])

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [])

  const previous = () => {
    setCurrentIndex((index) => getPreviousIndex(index))
    showControlsTemporarily()
  }

  const next = () => {
    setCurrentIndex((index) => getNextIndex(index, slides.length))
    showControlsTemporarily()
  }

  return (
    <main
      ref={rootRef}
      className="etra-presentation-root"
      dir="rtl"
      onPointerMove={showControlsTemporarily}
      onPointerDown={showControlsTemporarily}
    >
      <div
        ref={slotRef}
        className="etra-presentation-stage-slot"
        style={{
          width: PRESENTATION_WIDTH * scale,
          height: PRESENTATION_HEIGHT * scale,
        }}
      >
        <div
          ref={stageRef}
          className="etra-presentation-stage"
          style={{ transform: `scale(${scale})` }}
        >
          {slides.map((slide, index) => {
            const SlideComponent = slide.component
            const isActive = index === currentIndex

            return (
              <div
                className={`etra-slide-shell ${isActive ? 'is-active' : ''}`}
                data-slide-number={slide.number}
                aria-hidden={!isActive}
                key={slide.number}
              >
                <SlideComponent />
              </div>
            )
          })}
        </div>
      </div>

      <div className="etra-presentation-progress" aria-hidden="true">
        <span style={{ width: `${((currentIndex + 1) / slides.length) * 100}%` }} />
      </div>

      <PresentationControls
        current={currentIndex + 1}
        total={slides.length}
        visible={controlsVisible && !controlsPinnedHidden}
        isFullscreen={isFullscreen}
        onPrevious={previous}
        onNext={next}
        onFullscreen={() => void toggleFullscreen()}
        onPrint={() => window.print()}
        onHide={() => {
          setControlsPinnedHidden(true)
          setControlsVisible(false)
        }}
      />
    </main>
  )
}
