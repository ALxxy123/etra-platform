import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Container } from "../components/Container/Container";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { productPricing } from "../lib/productPricing";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./searchScreen.css";

/**
 * البحث العام.
 *
 * `GET /search?q=` كان جاهزاً بلا مستهلك — ومعه Meilisearch يرتدّ إلى القاعدة
 * عند تعذّره. فلم يكن في المنصة سبيل للبحث عن برنامج إلا بتصفّح المتجر.
 *
 * والاستعلام في **الرابط** لا في الحالة وحدها: نتيجة بحث تُشارَك وتُحفظ
 * ويُرجَع إليها بزرّ الرجوع، وبحثٌ يعيش في الذاكرة وحدها يضيع بأول تنقّل.
 */

type SearchHit = {
  id: string;
  title: string;
  slug: string;
  thumbnailUrl: string | null;
  price: string | number | null;
  compareAtPrice?: string | number | null;
  isFree: boolean;
};

type SearchResponse = { source: string; results: SearchHit[] };

const EMPTY: SearchResponse = { source: "database", results: [] };

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [draft, setDraft] = useState(query);

  // الرابط هو المصدر: فتحُ نتيجةٍ محفوظة يملأ الحقل بما بُحث عنه.
  useEffect(() => {
    setDraft(query);
  }, [query]);

  const trimmed = query.trim();
  const results = useBackendResource<SearchResponse>({
    /*
     * لا نداء قبل حرفين: حرف واحد يطابق نصف الكتالوج فيرهق الخادم ويعطي
     * نتيجة بلا معنى. و`null` يمنع الطلب أصلاً.
     */
    path:
      trimmed.length >= 2
        ? `/search?q=${encodeURIComponent(trimmed)}`
        : null,
    initial: EMPTY,
    auth: false,
    isEmpty: (data) => data.results.length === 0,
    errorMessage: "تعذّر تنفيذ البحث. حاول مجدداً.",
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const next = draft.trim();
    // `replace` حتى لا يمتلئ سجلّ الرجوع بكل تنقيح للاستعلام.
    setParams(next ? { q: next } : {}, { replace: true });
  }

  return (
    <div className="search-page">
      <Container className="search-page__frame">
        <h1 className="search-page__title">البحث</h1>

        <form className="search-page__form" role="search" onSubmit={submit}>
          <label className="visually-hidden" htmlFor="site-search">
            ابحث في برامج إترا
          </label>
          <input
            id="site-search"
            type="search"
            value={draft}
            placeholder="ابحث عن معسكر أو ورشة…"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="search-page__submit">
            بحث
          </button>
        </form>

        {trimmed.length < 2 ? (
          <p className="search-page__hint" role="status">
            اكتب حرفين على الأقل لبدء البحث.
          </p>
        ) : results.status === "loading" ? (
          <p className="search-page__hint" role="status" aria-live="polite">
            جارٍ البحث…
          </p>
        ) : results.status === "error" ? (
          <div className="search-page__hint" role="alert">
            <p>{results.error}</p>
            <button type="button" onClick={results.retry}>
              إعادة المحاولة
            </button>
          </div>
        ) : results.data.results.length === 0 ? (
          <p className="search-page__hint" role="status">
            لا نتائج لـ «{trimmed}». جرّب كلمة أعمّ.
          </p>
        ) : (
          <>
            <p className="search-page__count" role="status" aria-live="polite">
              {formatArNumber(results.data.results.length)} نتيجة
            </p>
            <ul className="search-results">
              {results.data.results.map((hit) => {
                const pricing = productPricing(hit);
                return (
                  <li key={hit.id}>
                    {/*
                      `/bootcamps/:slug` لا `/courses/:slug`: الثاني مسار قديم
                      لا يزال يُحيل إلى الأول، فكل نتيجة بحث كانت تكلّف قفزة
                      إحالة زائدة قبل أن تصل صفحتها.
                    */}
                    <Link
                      className="search-result"
                      to={`/bootcamps/${hit.slug}`}
                    >
                      {hit.thumbnailUrl ? (
                        <img
                          src={hit.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          width={160}
                          height={90}
                        />
                      ) : (
                        <span className="search-result__blank" aria-hidden />
                      )}
                      <span className="search-result__copy">
                        <strong>{hit.title}</strong>
                      </span>
                      <span className="search-result__price">
                        {pricing.kind === "free" ? (
                          <>
                            مجاناً
                            {pricing.compareAt !== null ? (
                              <SaudiRiyalAmount
                                amount={pricing.compareAt}
                                fractionDigits={0}
                                struck
                              />
                            ) : null}
                          </>
                        ) : pricing.kind === "unknown" ? (
                          "السعر يُعلن قريباً"
                        ) : (
                          <SaudiRiyalAmount
                            amount={pricing.price}
                            fractionDigits={0}
                          />
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Container>
    </div>
  );
}
