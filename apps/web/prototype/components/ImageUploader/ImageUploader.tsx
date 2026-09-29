import { ImagePlus, RotateCcw, Trash2, UploadCloud, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  cropForSpec,
  cropPreviewStyle,
  processImage,
  IMAGE_SPECS,
  PRODUCT_IMAGE_ACCEPT,
  validateImage,
  type ImageSpec,
  type ImageSpecKey,
} from "../../lib/productImage";
import { uploadImage } from "../../lib/storageUpload";
import { Button } from "../Button/Button";
import "../ProductImageUploader/ProductImageUploader.css";

/**
 * رافع الصور في المنصّة — **مصدر واحد لكل صورة تُرفع**.
 *
 * كان هذا المكوّن مقصوراً على غلاف المنتج (١٦:٩)، فبقيت الأوسمة وأغلفة
 * المدوّنة وصور الحسابات حقولَ «الصق رابطاً»: المستخدم يلصق رابط موقع آخر
 * فيتغيّر أو يسقط أو يعدّ زياراتنا، ومن لا يملك مستضيفاً لا يضع صورة أصلاً.
 *
 * وهو يقصّ ويصغّر ويحوّل إلى WebP **في المتصفّح قبل الرفع**: صورة الهاتف
 * بـ٨MB لا تُرفع كما هي لتُحمَّل في كل قائمة تظهر فيها. الجودة تأتي من قصٍّ
 * محكم ودقّةٍ تكفي شاشات 2x، لا من حجم الملف.
 */

type CropState = {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
};

type UploadState =
  | { kind: "empty" }
  | ({ kind: "crop" } & CropState)
  | ({ kind: "processing" } & CropState)
  | {
      kind: "uploading";
      file: File;
      previewUrl: string;
      progress: number;
      controller: AbortController;
    }
  | ({
      kind: "failed";
      message: string;
      retryStage: "process" | "upload";
    } & CropState)
  | { kind: "ready"; url: string };

export type ImageUploaderProps = {
  value: string | null;
  onChange: (url: string | null) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  label?: string;
  /** الشكل والحدود والغرض — راجع `IMAGE_SPECS`. */
  spec?: ImageSpecKey;
};

export function ImageUploader({
  value,
  onChange,
  onBusyChange,
  disabled = false,
  label = "صورة المنتج",
  spec: specKey = "product",
}: ImageUploaderProps) {
  const spec: ImageSpec = IMAGE_SPECS[specKey];
  const square = spec.aspect === 1;
  const [state, setState] = useState<UploadState>(() =>
    value ? { kind: "ready", url: value } : { kind: "empty" },
  );
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const operationRef = useRef(0);
  const mountedRef = useRef(true);
  /*
   * معرّف فريد لكل نسخة.
   *
   * كان معرّف العنوان نصّاً ثابتاً في المكوّن. وصفحة فيها رافعان
   * (غلاف المقال وصورة الكاتب مثلاً) تُنتج معرّفاً مكرّراً، فيشير
   * `aria-labelledby` في كليهما إلى الأوّل — ويسمع قارئ الشاشة الاسم نفسه
   * مرّتين ولا يعرف أيّهما يملأ.
   */
  const labelId = `image-uploader-${useId().replace(/:/g, "")}`;

  useEffect(() => {
    operationRef.current += 1;
    controllerRef.current?.abort();
    setState(value ? { kind: "ready", url: value } : { kind: "empty" });
  }, [value]);

  const busyChangeRef = useRef(onBusyChange);
  busyChangeRef.current = onBusyChange;

  useEffect(() => {
    /*
     * `crop` مشغولة أيضاً. كانت مستثناة، فيختار الأدمن صورة جديدة ويضبط
     * القصّ ثم يضغط «حفظ» قبل «اعتماد ورفع» — فيُحفظ الرابط **القديم** بلا
     * أي تنبيه، والصورة التي اختارها تضيع. عملٌ لم يُعتمد بعد ليس فراغاً.
     */
    const busy =
      state.kind === "crop" ||
      state.kind === "processing" ||
      state.kind === "uploading";
    onBusyChange?.(busy);
  }, [onBusyChange, state.kind]);

  useEffect(() => {
    /*
     * الرافع المُزال ليس مشغولاً.
     *
     * بدون هذا يبقى «مشغول» عالقاً عند صاحب النموذج بعد إغلاقه: الأدمن يختار
     * غلافاً ويصل إلى القصّ ثم يُلغي، فتُزال الشاشة والحالة `true` كما هي —
     * ويبقى زرّ الحفظ معطّلاً في كل فتحة تالية برسالة «أنهِ اعتماد صورة
     * الغلاف أولاً» وليس هناك صورة أصلاً. مخرجه الوحيد إعادة تحميل الصفحة.
     */
    return () => busyChangeRef.current?.(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      operationRef.current += 1;
      controllerRef.current?.abort();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  function clearPreview() {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
  }

  const openPicker = () => inputRef.current?.click();

  async function selectFile(file: File) {
    const operation = ++operationRef.current;
    controllerRef.current?.abort();
    clearPreview();
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      if (!mountedRef.current || operation !== operationRef.current) return;
      const problem = validateImage(
        file,
        { width: bitmap.width, height: bitmap.height },
        spec,
      );
      if (problem) {
        setState({
          kind: "failed",
          file,
          previewUrl: "",
          width: bitmap.width,
          height: bitmap.height,
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          message: problem,
          retryStage: "process",
        });
        return;
      }
      const previewUrl = URL.createObjectURL(file);
      previewRef.current = previewUrl;
      setState({
        kind: "crop",
        file,
        previewUrl,
        width: bitmap.width,
        height: bitmap.height,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      });
    } catch {
      if (!mountedRef.current || operation !== operationRef.current) return;
      setState({ kind: "empty" });
    } finally {
      bitmap?.close();
    }
  }

  async function beginUpload(
    processed: File,
    cropState: CropState,
    operation = ++operationRef.current,
  ) {
    if (!mountedRef.current || operation !== operationRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({
      kind: "uploading",
      file: processed,
      previewUrl: cropState.previewUrl,
      progress: 0,
      controller,
    });
    try {
      const url = await uploadImage(processed, spec.purpose, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (!mountedRef.current || operation !== operationRef.current) return;
          setState((current) =>
            current.kind === "uploading" ? { ...current, progress } : current,
          );
        },
      });
      if (!mountedRef.current || operation !== operationRef.current) return;
      controllerRef.current = null;
      clearPreview();
      setState({ kind: "ready", url });
      onChange(url);
    } catch (error) {
      if (!mountedRef.current || operation !== operationRef.current) return;
      controllerRef.current = null;
      const message =
        error instanceof DOMException && error.name === "AbortError"
          ? "أُلغي رفع الصورة."
          : error instanceof Error
            ? error.message
            : "تعذّر رفع الصورة.";
      setState({
        kind: "failed",
        ...cropState,
        file: processed,
        message,
        retryStage: "upload",
      });
    }
  }

  async function processAndUpload(cropState: CropState) {
    const operation = ++operationRef.current;
    setState({ kind: "processing", ...cropState });
    try {
      const crop = cropForSpec(
        { width: cropState.width, height: cropState.height },
        spec,
        cropState.zoom,
        cropState.offsetX,
        cropState.offsetY,
      );
      const processed = await processImage(cropState.file, crop, spec);
      if (!mountedRef.current || operation !== operationRef.current) return;
      await beginUpload(processed, cropState, operation);
    } catch (error) {
      if (!mountedRef.current || operation !== operationRef.current) return;
      setState({
        kind: "failed",
        ...cropState,
        message:
          error instanceof Error ? error.message : "تعذّرت معالجة الصورة.",
        retryStage: "process",
      });
    }
  }

  function retry() {
    if (state.kind !== "failed" || !state.previewUrl) {
      openPicker();
      return;
    }
    if (state.retryStage === "upload") void beginUpload(state.file, state);
    else void processAndUpload(state);
  }

  function remove() {
    operationRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    clearPreview();
    setState({ kind: "empty" });
    onChange(null);
  }

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) setDragging(true);
  };
  const onDragLeave = () => setDragging(false);
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files.item(0);
    if (file && !disabled) void selectFile(file);
  };
  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.item(0);
    event.target.value = "";
    if (file) void selectFile(file);
  };

  const cropState =
    state.kind === "crop" || state.kind === "processing" ? state : null;
  // `contain` لا قصّ فيه: الصورة كاملةً داخل الإطار، بلا تكبير ولا إزاحة.
  const contain = spec.fit === "contain";
  const previewStyle = !cropState
    ? undefined
    : contain
      ? {
          left: "0",
          top: "0",
          width: "100%",
          height: "100%",
          objectFit: "contain" as const,
        }
      : cropPreviewStyle(
          { width: cropState.width, height: cropState.height },
          cropForSpec(
            { width: cropState.width, height: cropState.height },
            spec,
            cropState.zoom,
            cropState.offsetX,
            cropState.offsetY,
          ),
        );

  return (
    <section
      className={`product-image-field${square ? " product-image-field--square" : ""}`}
      aria-labelledby={labelId}
      /*
       * النسبة وحدّ المعاينة وشكلها تصل CSS بدل تثبيتها في الورقة: الإطار
       * نفسه يخدم المربّع والدائرة. وحدّ المعاينة مقيَّد بما تحفظه المواصفة
       * فعلاً — معاينة أعرض من المصدر تُري المستخدم صورةً مكبَّرة ضبابية.
       */
      style={{
        ["--uploader-aspect" as string]: String(spec.aspect),
        ["--uploader-preview-max" as string]: `${spec.preview.maxPx}px`,
        ["--uploader-preview-radius" as string]: spec.preview.round
          ? '50%'
          : '12px',
      }}
    >
      <div className="product-image-field__heading">
        <div>
          <h3 id={labelId}>{label}</h3>
          <p>{spec.hint}</p>
        </div>
        <span>{spec.sizeHint}</span>
      </div>

      <div
        className={`product-image-uploader ${dragging ? "is-dragging" : ""}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          type="file"
          accept={PRODUCT_IMAGE_ACCEPT}
          hidden
          disabled={disabled}
          onChange={onInputChange}
        />

        {state.kind === "empty" ? (
          <div className="product-image-uploader__empty">
            <span className="product-image-uploader__icon">
              <ImagePlus size={30} aria-hidden />
            </span>
            <strong>اسحب الصورة هنا</strong>
            <p>
              {contain
                ? "أو اخترها من جهازك، ثم اعتمدها للرفع."
                : "أو اخترها من جهازك، ثم اضبط موضعها قبل الرفع."}
            </p>
            <Button type="button" onClick={openPicker} disabled={disabled}>
              <UploadCloud size={17} aria-hidden /> اختر صورة من الجهاز
            </Button>
          </div>
        ) : null}

        {cropState ? (
          <div className="product-image-uploader__editor">
            <div className="product-image-uploader__crop-frame">
              <img
                src={cropState.previewUrl}
                alt="معاينة قصّ الصورة"
                style={previewStyle}
              />
              <span aria-hidden className="product-image-uploader__grid" />
            </div>
            {state.kind === "crop" ? (
              <div className="product-image-uploader__controls">
                {contain ? null : (
                  <>
                    <label>
                      <span>التكبير</span>
                      <input
                        aria-label="تكبير الصورة"
                        type="range"
                        min="1"
                        max="3"
                        step="0.05"
                        value={state.zoom}
                        onChange={(event) =>
                          setState({
                            ...state,
                            zoom: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>الموضع الأفقي</span>
                      <input
                        aria-label="الموضع الأفقي للصورة"
                        type="range"
                        min="-1"
                        max="1"
                        step="0.05"
                        value={state.offsetX}
                        onChange={(event) =>
                          setState({
                            ...state,
                            offsetX: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>الموضع العمودي</span>
                      <input
                        aria-label="الموضع العمودي للصورة"
                        type="range"
                        min="-1"
                        max="1"
                        step="0.05"
                        value={state.offsetY}
                        onChange={(event) =>
                          setState({
                            ...state,
                            offsetY: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  </>
                )}
                {/*
                  تحذير صريح لا تلميح. هذه الخطوة هي التي ضاعت فيها أغلفة
                  المعسكرات: الأدمن يرى صورته في هذه المعاينة فيظنّها محفوظة،
                  ثم يضغط «حفظ» في النموذج — والحقل ما زال فارغاً. فيراها في
                  لوحته ولا يراها زائر واحد.
                */}
                <p
                  className="product-image-uploader__pending"
                  role="status"
                  aria-live="polite"
                >
                  <strong>لم تُرفع الصورة بعد.</strong> اضغط «اعتماد ورفع»
                  لحفظها — وإلا لن تظهر للزوّار.
                </p>
                <div className="product-image-uploader__actions">
                  {contain ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() =>
                        setState({ ...state, zoom: 1, offsetX: 0, offsetY: 0 })
                      }
                    >
                      <RotateCcw size={16} aria-hidden /> إعادة الضبط
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => void processAndUpload(state)}
                  >
                    اعتماد ورفع
                  </Button>
                </div>
              </div>
            ) : (
              <div
                className="product-image-uploader__working"
                aria-live="polite"
              >
                <span className="product-image-uploader__spinner" aria-hidden />
                <strong>
                  جارٍ تحسين الصورة وتحويلها إلى{" "}
                  {{ png: "PNG", jpeg: "JPEG", webp: "WebP" }[spec.format ?? "webp"]}…
                </strong>
              </div>
            )}
          </div>
        ) : null}

        {state.kind === "uploading" ? (
          <div className="product-image-uploader__working" aria-live="polite">
            <img src={state.previewUrl} alt="معاينة الصورة الجاري رفعها" />
            <strong>جارٍ رفع الصورة… {state.progress}%</strong>
            <progress
              max={100}
              value={state.progress}
              role="progressbar"
              aria-label="تقدم رفع الصورة"
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => state.controller.abort()}
            >
              <X size={16} aria-hidden /> إلغاء الرفع
            </Button>
          </div>
        ) : null}

        {state.kind === "failed" ? (
          <div className="product-image-uploader__error" role="alert">
            <strong>لم تكتمل الصورة</strong>
            <p>{state.message}</p>
            <div className="product-image-uploader__actions">
              <Button type="button" onClick={retry}>
                إعادة المحاولة
              </Button>
              <Button type="button" variant="ghost" onClick={openPicker}>
                اختيار صورة أخرى
              </Button>
            </div>
          </div>
        ) : null}

        {state.kind === "ready" ? (
          <div className="product-image-uploader__ready">
            <img src={state.url} alt="معاينة الصورة المحفوظة" />
            <div>
              <span className="product-image-uploader__success">
                جاهزة للنشر
              </span>
              <div className="product-image-uploader__actions">
                <Button type="button" onClick={openPicker} disabled={disabled}>
                  استبدال الصورة
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={remove}
                  disabled={disabled}
                >
                  <Trash2 size={16} aria-hidden /> إزالة الصورة
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
