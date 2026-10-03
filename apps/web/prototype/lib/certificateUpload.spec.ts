import { describe, expect, it } from 'vitest'
import { certificateUploadError } from './certificateUpload'

describe('certificate PDF upload validation', () => {
  it('rejects oversized, empty and disguised non PDF documents before sending', () => {
    expect(certificateUploadError({ type: 'image/png', size: 100, name: 'certificate.pdf' })).toBeTruthy()
    expect(certificateUploadError({ type: 'application/pdf', size: 0, name: 'certificate.pdf' })).toBeTruthy()
    expect(certificateUploadError({ type: 'application/pdf', size: 5 * 1024 * 1024 + 1, name: 'certificate.pdf' })).toBeTruthy()
    expect(certificateUploadError({ type: 'application/pdf', size: 500, name: 'certificate.pdf' })).toBeNull()
  })
})
