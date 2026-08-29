# Product Image Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give admins a local-file-only, accessible, high-quality 16:9 cover-image workflow shared by courses and bootcamps.

**Architecture:** Add a dedicated admin-only product-image upload ticket on the API, pure image validation/crop math, browser-side WebP processing, and an abortable XHR uploader with real progress. A reusable React component owns the crop/preview/upload state and writes only the resulting public URL into existing `thumbnailUrl` form state.

**Tech Stack:** React 19, TypeScript 5.7, Canvas 2D, `createImageBitmap`, XMLHttpRequest, NestJS 11, Zod, Cloudflare R2/S3 presigned PUT, Vitest.

## Global Constraints

- Product images come from the admin's device only; no URL input remains.
- Accept JPEG, PNG, and WebP; reject SVG, GIF, unknown types, files above 12MB, and sources below 1280×720.
- Final aspect ratio is 16:9; maximum output is 1920×1080; never upscale beyond the selected crop.
- Product-image upload tickets are admin-only and use `product-images/` object keys.
- Existing stored image URLs remain displayable, replaceable, and removable.
- Do not save a product while its image is being processed or uploaded.

---

## File Structure

- `apps/api/src/modules/storage/dto/storage.dto.ts`: product-image ticket validation.
- `apps/api/src/modules/storage/storage.{controller,service}.ts`: admin-only ticket and prefixed key.
- `apps/web/prototype/lib/productImage.ts`: pure validation/crop/output calculations and Canvas processing.
- `apps/web/prototype/lib/storageUpload.ts`: abortable presigned PUT with progress.
- `apps/web/prototype/components/ProductImageUploader/ProductImageUploader.tsx`: uploader state machine and crop controls.
- `apps/web/prototype/components/ProductImageUploader/ProductImageUploader.css`: responsive operate-mode UI.
- `apps/web/prototype/pages/adminScreens.tsx`: course integration.
- `apps/web/prototype/pages/adminBootcamps.tsx`: bootcamp integration.

---

### Task 1: Add an admin-only product-image upload ticket

**Files:**
- Modify: `apps/api/src/modules/storage/dto/storage.dto.ts`
- Modify: `apps/api/src/modules/storage/storage.controller.ts`
- Modify: `apps/api/src/modules/storage/storage.service.ts`
- Modify: `apps/api/src/modules/storage/storage.service.spec.ts`
- Create: `apps/api/src/modules/storage/storage.controller.spec.ts`

**Interfaces:**
- Produces: `POST /storage/product-image/upload` body `{ fileName, contentType, fileSize }`.
- Produces: `{ key, uploadUrl, publicUrl }` with a `product-images/YYYY-MM-DD/` key.

- [ ] **Step 1: Write failing service and controller tests**

Add to `storage.service.spec.ts`:

```ts
it('issues only product-image types under a dedicated prefix', async () => {
  const { service } = build()
  const ticket = await service.createProductImageUpload('غلاف.png', 'image/png', 2_000_000)
  expect(ticket.key).toMatch(/^product-images\/\d{4}-\d{2}-\d{2}\//)
  expect(ticket.publicUrl).toBe(`https://files.etra.sa/${ticket.key}`)
})

it.each([
  ['x.svg', 'image/svg+xml', 20_000],
  ['x.gif', 'image/gif', 20_000],
  ['x.png', 'image/png', 12 * 1024 * 1024 + 1],
])('rejects an invalid product image %s', async (name, type, size) => {
  const { service, files } = build()
  await expect(service.createProductImageUpload(name, type, size)).rejects.toBeInstanceOf(BadRequestException)
  expect(files.getUploadUrl).not.toHaveBeenCalled()
})
```

Create `storage.controller.spec.ts` with Nest metadata assertions:

```ts
import 'reflect-metadata'
import { ROLES } from '@etra/constants'
import { describe, expect, it } from 'vitest'
import { ROLES_KEY } from '../../common/decorators/roles.decorator'
import { StorageController } from './storage.controller'

describe('StorageController product image ticket', () => {
  it('is admin-only', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, StorageController.prototype.productImageUpload)
    expect(roles).toEqual([ROLES.ADMIN])
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/api/src/modules/storage/storage.service.spec.ts apps/api/src/modules/storage/storage.controller.spec.ts
```

Expected: FAIL because the DTO, method, and controller route do not exist.

- [ ] **Step 3: Add the strict Zod DTO**

In `apps/api/src/modules/storage/dto/storage.dto.ts`:

```ts
const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const createProductImageUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.enum(PRODUCT_IMAGE_TYPES),
  fileSize: z.number().int().positive().max(12 * 1024 * 1024),
})
export class CreateProductImageUploadDto extends createZodDto(createProductImageUploadSchema) {}
```

- [ ] **Step 4: Implement the service and route**

Add to `StorageService`:

```ts
async createProductImageUpload(fileName: string, contentType: string, fileSize: number) {
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp'])
  if (!allowed.has(contentType.toLowerCase())) throw new BadRequestException('نوع صورة المنتج غير مسموح')
  if (!Number.isInteger(fileSize) || fileSize <= 0 || fileSize > 12 * 1024 * 1024) {
    throw new BadRequestException('حجم صورة المنتج يجب ألا يتجاوز 12MB')
  }
  const key = buildObjectKey(fileName, 'product-images')
  const uploadUrl = await this.files.getUploadUrl(key, contentType)
  return { key, uploadUrl, publicUrl: this.files.getPublicUrl(key) }
}
```

Change `buildObjectKey(fileName: string)` to `buildObjectKey(fileName: string, prefix?: string)` and return `[prefix, today, file].filter(Boolean).join('/')`.

Add to `StorageController`:

```ts
// Add CreateProductImageUploadDto to the existing import from ./dto/storage.dto.
@Roles(ROLES.ADMIN)
@Post('product-image/upload')
productImageUpload(@Body() dto: CreateProductImageUploadDto) {
  return this.storage.createProductImageUpload(dto.fileName, dto.contentType, dto.fileSize)
}
```

- [ ] **Step 5: Verify and commit**

```powershell
pnpm exec vitest run apps/api/src/modules/storage
pnpm --filter @etra/api typecheck
git add apps/api/src/modules/storage
git commit -m "feat(api): add admin product image upload tickets"
```

---

### Task 2: Implement pure image validation and crop math

**Files:**
- Create: `apps/web/prototype/lib/productImage.ts`
- Create: `apps/web/prototype/lib/productImage.spec.ts`

**Interfaces:**
- Produces: `validateProductImage(file, dimensions)`.
- Produces: `coverCrop(source, zoom, offsetX, offsetY)`.
- Produces: `outputSize(crop)`.
- Produces: `processProductImage(file, crop): Promise<File>`.

- [ ] **Step 1: Write failing pure tests**

Create `productImage.spec.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { coverCrop, outputSize, validateProductImage } from './productImage'

describe('product image validation', () => {
  it('accepts only jpeg/png/webp within 12MB and at least 1280×720', () => {
    expect(validateProductImage({ type: 'image/webp', size: 2_000_000 }, { width: 1920, height: 1080 })).toBeNull()
    expect(validateProductImage({ type: 'image/svg+xml', size: 1 }, { width: 1920, height: 1080 })).toMatch(/JPG|PNG|WebP/)
    expect(validateProductImage({ type: 'image/png', size: 13 * 1024 * 1024 }, { width: 1920, height: 1080 })).toMatch(/12MB/)
    expect(validateProductImage({ type: 'image/png', size: 1 }, { width: 1200, height: 700 })).toMatch(/1280×720/)
  })
})

describe('16:9 crop', () => {
  it('centers a landscape source and clamps offsets', () => {
    expect(coverCrop({ width: 2400, height: 1600 }, 1, 0, 0)).toEqual({ x: 0, y: 125, width: 2400, height: 1350 })
    const moved = coverCrop({ width: 2400, height: 1600 }, 1.2, 99, -99)
    expect(moved.x).toBeGreaterThanOrEqual(0)
    expect(moved.y).toBeGreaterThanOrEqual(0)
    expect(moved.x + moved.width).toBeLessThanOrEqual(2400)
  })

  it('never upscales output', () => {
    expect(outputSize({ x: 0, y: 0, width: 1600, height: 900 })).toEqual({ width: 1600, height: 900 })
    expect(outputSize({ x: 0, y: 0, width: 3200, height: 1800 })).toEqual({ width: 1920, height: 1080 })
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/lib/productImage.spec.ts
```

- [ ] **Step 3: Implement constants and pure functions**

Use:

```ts
export const PRODUCT_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp'
export const PRODUCT_IMAGE_MAX_BYTES = 12 * 1024 * 1024
export const PRODUCT_IMAGE_MIN = { width: 1280, height: 720 } as const
export type CropRect = { x: number; y: number; width: number; height: number }

export function validateProductImage(file: Pick<File, 'type' | 'size'>, size: { width: number; height: number }): string | null {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'اختر صورة بصيغة JPG أو PNG أو WebP.'
  if (file.size > PRODUCT_IMAGE_MAX_BYTES) return 'حجم الصورة يجب ألا يتجاوز 12MB.'
  if (size.width < 1280 || size.height < 720) return 'أبعاد الصورة يجب ألا تقل عن 1280×720.'
  return null
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function coverCrop(source: { width: number; height: number }, zoom = 1, offsetX = 0, offsetY = 0): CropRect {
  const sourceRatio = source.width / source.height
  const width = sourceRatio >= 16 / 9 ? source.height * 16 / 9 / zoom : source.width / zoom
  const height = width * 9 / 16
  const maxX = source.width - width
  const maxY = source.height - height
  return { x: clamp((maxX / 2) * (1 + offsetX), 0, maxX), y: clamp((maxY / 2) * (1 + offsetY), 0, maxY), width, height }
}

export function outputSize(crop: CropRect) {
  const scale = Math.min(1, 1920 / crop.width, 1080 / crop.height)
  return { width: Math.round(crop.width * scale), height: Math.round(crop.height * scale) }
}
```

- [ ] **Step 4: Add browser processing**

Implement `processProductImage` in the same file:

```ts
export async function processProductImage(file: File, crop: CropRect): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const size = outputSize(crop)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('تعذّرت معالجة الصورة في هذا المتصفح')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('تعذّر إنشاء WebP')), 'image/webp', 0.92))
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'product-cover'}.webp`, { type: 'image/webp', lastModified: Date.now() })
  } finally {
    bitmap.close()
  }
}
```

- [ ] **Step 5: Verify and commit**

```powershell
pnpm exec vitest run apps/web/prototype/lib/productImage.spec.ts
pnpm --filter @etra/web typecheck
git add apps/web/prototype/lib/productImage.ts apps/web/prototype/lib/productImage.spec.ts
git commit -m "feat(web): validate and process product covers"
```

---

### Task 3: Add abortable upload progress

**Files:**
- Modify: `apps/web/prototype/lib/storageUpload.ts`
- Create: `apps/web/prototype/lib/storageUpload.spec.ts`

**Interfaces:**
- Produces: `uploadProductImage(file, { onProgress, signal }): Promise<string>`.

- [ ] **Step 1: Write failing uploader tests with a fake XMLHttpRequest**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadProductImage } from './storageUpload'

const { backendPostMock } = vi.hoisted(() => ({ backendPostMock: vi.fn() }))
vi.mock('./backendClient', () => ({ backendPost: backendPostMock }))

class FakeXMLHttpRequest {
  static latest: FakeXMLHttpRequest
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
  status = 0
  onload: ((event: ProgressEvent) => void) | null = null
  onerror: ((event: ProgressEvent) => void) | null = null
  onabort: ((event: ProgressEvent) => void) | null = null
  onloadend: ((event: ProgressEvent) => void) | null = null
  open = vi.fn()
  setRequestHeader = vi.fn()
  send = vi.fn()
  abort = vi.fn(() => this.onabort?.({} as ProgressEvent))
  constructor() { FakeXMLHttpRequest.latest = this }
}

describe('uploadProductImage', () => {
  beforeEach(() => {
    backendPostMock.mockReset()
    vi.stubGlobal('XMLHttpRequest', FakeXMLHttpRequest)
  })

it('requests a product ticket and reports PUT progress', async () => {
  const progress: number[] = []
  backendPostMock.mockResolvedValue({ uploadUrl: 'https://r2.test/upload', publicUrl: 'https://files.test/x.webp' })
  const promise = uploadProductImage(new File(['x'], 'x.webp', { type: 'image/webp' }), { onProgress: (value) => progress.push(value) })
  const fakeXhr = FakeXMLHttpRequest.latest
  fakeXhr.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 } as ProgressEvent)
  fakeXhr.status = 200
  fakeXhr.onload?.({} as ProgressEvent)
  fakeXhr.onloadend?.({} as ProgressEvent)
  await expect(promise).resolves.toBe('https://files.test/x.webp')
  expect(progress).toContain(50)
  expect(backendPostMock).toHaveBeenCalledWith('/storage/product-image/upload', { fileName: 'x.webp', contentType: 'image/webp', fileSize: 1 })
})

  it('aborts the PUT and rejects with AbortError', async () => {
    backendPostMock.mockResolvedValue({ uploadUrl: 'https://r2.test/upload', publicUrl: 'https://files.test/x.webp' })
    const controller = new AbortController()
    const promise = uploadProductImage(new File(['x'], 'x.webp', { type: 'image/webp' }), { signal: controller.signal })
    await Promise.resolve()
    const fakeXhr = FakeXMLHttpRequest.latest
    controller.abort()
    expect(fakeXhr.abort).toHaveBeenCalledOnce()
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/lib/storageUpload.spec.ts
```

- [ ] **Step 3: Implement XHR upload**

```ts
export async function uploadProductImage(file: File, options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}): Promise<string> {
  const ticket = await backendPost<{ uploadUrl: string; publicUrl: string }>('/storage/product-image/upload', { fileName: file.name, contentType: file.type, fileSize: file.size })
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    options.signal?.addEventListener('abort', abort, { once: true })
    xhr.open('PUT', ticket.uploadUrl)
    xhr.setRequestHeader('Content-Type', file.type)
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) options.onProgress?.(Math.round(event.loaded / event.total * 100)) }
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`رفض التخزين الرفع (${xhr.status})`))
    xhr.onerror = () => reject(new Error('انقطع الاتصال أثناء رفع الصورة'))
    xhr.onabort = () => reject(new DOMException('أُلغي رفع الصورة', 'AbortError'))
    xhr.onloadend = () => options.signal?.removeEventListener('abort', abort)
    xhr.send(file)
  })
  return ticket.publicUrl
}
```

- [ ] **Step 4: Verify and commit**

```powershell
pnpm exec vitest run apps/web/prototype/lib/storageUpload.spec.ts
pnpm --filter @etra/web typecheck
git add apps/web/prototype/lib/storageUpload.ts apps/web/prototype/lib/storageUpload.spec.ts
git commit -m "feat(web): report product image upload progress"
```

---

### Task 4: Build the reusable product-image component

**Files:**
- Create: `apps/web/prototype/components/ProductImageUploader/ProductImageUploader.tsx`
- Create: `apps/web/prototype/components/ProductImageUploader/ProductImageUploader.css`
- Create: `apps/web/prototype/components/ProductImageUploader/ProductImageUploader.spec.ts`
- Modify: `apps/web/app/layout.tsx`

**Interfaces:**
- Produces: `ProductImageUploader({ value, onChange, onBusyChange, disabled, label })` where `onChange(string | null)` receives the stored public URL or removal and `onBusyChange(boolean)` prevents saving while processing or uploading.

- [ ] **Step 1: Write a failing source contract**

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const source = readFileSync(new URL('./ProductImageUploader.tsx', import.meta.url), 'utf8')

describe('ProductImageUploader', () => {
  it('supports drag, crop, progress, retry, replace and removal accessibly', () => {
    for (const token of ['onDrop', 'aria-label="تكبير الصورة"', 'role="progressbar"', 'إعادة المحاولة', 'استبدال الصورة', 'إزالة الصورة']) expect(source).toContain(token)
    expect(source).toContain('PRODUCT_IMAGE_ACCEPT')
    expect(source).toContain('processProductImage')
    expect(source).toContain('uploadProductImage')
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/components/ProductImageUploader/ProductImageUploader.spec.ts
```

- [ ] **Step 3: Implement the state machine**

Use this explicit state:

```ts
type UploadState =
  | { kind: 'empty' }
  | { kind: 'crop'; file: File; previewUrl: string; width: number; height: number; zoom: number; offsetX: number; offsetY: number }
  | { kind: 'processing'; previewUrl: string }
  | { kind: 'uploading'; previewUrl: string; progress: number; controller: AbortController }
  | { kind: 'failed'; file: File; previewUrl: string; message: string }
  | { kind: 'ready'; url: string }
```

On selection/drop: decode with `createImageBitmap(file, { imageOrientation: 'from-image' })`, validate, create one object URL, and enter `crop`. Revoke the object URL on replacement/unmount. On confirm: compute `coverCrop`, call `processProductImage`, then `uploadProductImage`. Keep the processed file in the failure state for retry. Call `onChange(url)` only after successful PUT; call `onChange(null)` only from explicit removal.

- [ ] **Step 4: Implement the UI and styles**

Use concrete drag and browse handlers:

```tsx
const openPicker = () => inputRef.current?.click()
const onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
  event.preventDefault()
  if (!disabled) setDragging(true)
}
const onDragLeave = () => setDragging(false)
const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
  event.preventDefault()
  setDragging(false)
  const file = event.dataTransfer.files.item(0)
  if (file && !disabled) void selectFile(file)
}
const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
  const file = event.target.files?.item(0)
  event.target.value = ''
  if (file) void selectFile(file)
}

<div
  className={`product-image-uploader ${dragging ? 'is-dragging' : ''}`}
  onDragOver={onDragOver}
  onDragLeave={onDragLeave}
  onDrop={onDrop}
>
  <input ref={inputRef} type="file" accept={PRODUCT_IMAGE_ACCEPT} hidden onChange={onInputChange} />
  {state.kind === 'empty' ? <Button type="button" onClick={openPicker}>اختر صورة من الجهاز</Button> : null}
  {state.kind === 'uploading' ? (
    <div aria-live="polite">
      <progress max={100} value={state.progress} role="progressbar" aria-label="تقدم رفع الصورة" />
      <span>{state.progress}%</span>
      <Button type="button" variant="ghost" onClick={() => state.controller.abort()}>إلغاء الرفع</Button>
    </div>
  ) : null}
  {state.kind === 'failed' ? <div role="alert"><p>{state.message}</p><Button type="button" onClick={retry}>إعادة المحاولة</Button></div> : null}
  {state.kind === 'ready' ? <div><img src={state.url} alt="معاينة صورة المنتج" /><Button type="button" onClick={openPicker}>استبدال الصورة</Button><Button type="button" variant="ghost" onClick={remove}>إزالة الصورة</Button></div> : null}
</div>
```

For `state.kind === 'crop'`, render the 16:9 preview plus three labelled range inputs whose values update `zoom`, `offsetX`, and `offsetY`; add explicit reset and «اعتماد ورفع» buttons. The frame uses `aspect-ratio: 16 / 9`, `overflow: hidden`, and the current image transform. All controls have Arabic labels and visible focus rings.

Import the CSS in `apps/web/app/layout.tsx`.

- [ ] **Step 5: Verify and commit**

```powershell
pnpm exec vitest run apps/web/prototype/components/ProductImageUploader/ProductImageUploader.spec.ts apps/web/prototype/lib/productImage.spec.ts apps/web/prototype/lib/storageUpload.spec.ts
pnpm --filter @etra/web typecheck
git add apps/web/prototype/components/ProductImageUploader apps/web/app/layout.tsx
git commit -m "feat(web): add professional product image uploader"
```

---

### Task 5: Integrate courses and bootcamps and remove URL inputs

**Files:**
- Modify: `apps/web/prototype/pages/adminScreens.tsx`
- Modify: `apps/web/prototype/pages/adminBootcamps.tsx`
- Modify: `apps/web/prototype/lib/bootcampForm.ts`
- Modify: `apps/web/prototype/lib/bootcampForm.spec.ts`
- Create: `apps/web/prototype/pages/product-image-policy.spec.ts`

**Interfaces:**
- Consumes: `ProductImageUploader`.

- [ ] **Step 1: Write the failing policy test**

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const courses = readFileSync(new URL('./adminScreens.tsx', import.meta.url), 'utf8')
const bootcamps = readFileSync(new URL('./adminBootcamps.tsx', import.meta.url), 'utf8')

describe('admin product image policy', () => {
  it('uses one local uploader and exposes no URL field', () => {
    for (const source of [courses, bootcamps]) {
      expect(source).toContain('<ProductImageUploader')
      expect(source).not.toContain('رابط صورة الغلاف')
      expect(source).not.toContain('placeholder="https://…"')
      expect(source).not.toContain('type="file"')
    }
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/pages/product-image-policy.spec.ts
```

- [ ] **Step 3: Integrate the course form**

Remove the URL `InputField`, raw file input, `uploadThumbnail`, and `uploading` state from `AdminTracks`. Insert:

```tsx
<ProductImageUploader
  label="صورة غلاف الدورة"
  value={form.thumbnailUrl || null}
  disabled={busyId !== null}
  onChange={(url) => set({ thumbnailUrl: url ?? '' })}
/>
```

Keep save disabled through a callback from the component: extend props with `onBusyChange?: (busy: boolean) => void`, store `imageBusy`, and set `disabled={busyId !== null || imageBusy}`.

- [ ] **Step 4: Integrate the bootcamp form and remove URL validation**

Replace its URL field with the same component and busy callback. In `validateBootcampForm`, remove only this block:

```ts
if (form.thumbnailUrl.trim() && !isHttpUrl(form.thumbnailUrl.trim())) {
  return 'رابط الصورة يجب أن يبدأ بـ https://'
}
```

Keep `thumbnailUrl` internal because existing records and the uploaded result still use it. Update `bootcampForm.spec.ts` so round-trip coverage retains an existing stored URL but no validation test invites typed URLs.

- [ ] **Step 5: Verify the full image phase**

```powershell
pnpm exec vitest run apps/api/src/modules/storage apps/web/prototype/lib/productImage.spec.ts apps/web/prototype/lib/storageUpload.spec.ts apps/web/prototype/components/ProductImageUploader/ProductImageUploader.spec.ts apps/web/prototype/pages/product-image-policy.spec.ts apps/web/prototype/lib/courseForm.spec.ts apps/web/prototype/lib/bootcampForm.spec.ts
pnpm typecheck
pnpm lint
pnpm build
```

Expected: zero failures.

- [ ] **Step 6: Run the Impeccable detector once over changed UI targets**

```powershell
node C:\Users\Gamer\.agents\skills\impeccable\scripts\detect.mjs --json apps/web/prototype/components/ProductImageUploader/ProductImageUploader.tsx apps/web/prototype/components/ProductImageUploader/ProductImageUploader.css apps/web/prototype/pages/adminScreens.tsx apps/web/prototype/pages/adminBootcamps.tsx
```

Expected: no blocking accessibility, responsive, token, or interaction findings. Fix findings as one batch, rerun the focused tests, and run at most one visual confirmation round.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/prototype/pages/adminScreens.tsx apps/web/prototype/pages/adminBootcamps.tsx apps/web/prototype/lib/bootcampForm.ts apps/web/prototype/lib/bootcampForm.spec.ts apps/web/prototype/pages/product-image-policy.spec.ts
git commit -m "feat(web): use local image upload for all products"
```

---

## Phase Completion Gate

Demonstrate these states on both course and bootcamp forms at desktop and mobile widths: empty, crop, processing, upload progress, failure/retry, ready, replace, and remove. Do not upload a test image to production; use local API/R2 test doubles until deployment is explicitly approved.
