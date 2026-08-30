import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { useBackendResource } from "../lib/useBackendResource";
import "./studentInvoices.css";

/**
 * فواتير المشتري.
 *
 * ## لماذا وُجدت
 *
 * صفحة الشروط تنصّ: «تصدر لك فاتورة إلكترونية عند إتمام كل عملية شراء
 * ناجحة، **وتجدها في حسابك**». والخادم يصدرها فعلاً برقم متسلسل سنوي عند كل
 * دفعة ناجحة — لكن `GET /invoices/mine` لم يكن له مستهلك واحد في الواجهة.
 *
 * فالمنصة تَعِد في **وثيقة نظامية** بشيء لا سبيل للوصول إليه. وهذا ليس نقص
 * ميزة بل التزام مكتوب غير منفَّذ.
 */

type Invoice = {
  id: string;
  number: string;
  sellerName: string | null;
  buyerName: string | null;
  subtotal: string | number;
  discountAmount: string | number;
  total: string | number;
  currency: string;
  issuedAt: string;
};

const NO_INVOICES: Invoice[] = [];
const noRows = (rows: Invoice[]) => rows.length === 0;

function issuedOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "arab",
  }).format(date);
}

export function StudentInvoices() {
  const invoices = useBackendResource<Invoice[]>({
    path: "/invoices/mine",
    initial: NO_INVOICES,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل فواتيرك.",
  });

  return (
    <section className="student-invoices">
      <header className="student-invoices__head">
        <h1>فواتيري</h1>
        <p>
          تصدر فاتورة إلكترونية عند كل عملية شراء ناجحة، وتبقى محفوظة هنا.
        </p>
      </header>

      <DashboardResourceState
        state={invoices}
        onRetry={invoices.retry}
        emptyTitle="لا فواتير بعد"
        emptyDescription="تظهر هنا فاتورة كل عملية شراء تتمّ من حسابك."
      >
        {(rows) => (
          <div className="student-invoices__scroll">
            <table className="student-invoices__table">
              <caption className="visually-hidden">
                فواتير مشترياتك، الأحدث أولاً
              </caption>
              <thead>
                <tr>
                  <th scope="col">رقم الفاتورة</th>
                  <th scope="col">التاريخ</th>
                  <th scope="col">الخصم</th>
                  <th scope="col">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((invoice) => {
                  const discount = Number(invoice.discountAmount ?? 0);
                  return (
                    <tr key={invoice.id}>
                      {/*
                        رقم الفاتورة سجلّ نظامي يُقتبس كما هو (ETRA-2026-000001)
                        — لا يُحوَّل لأرقام عربية هندية فيتعذّر مطابقته.
                      */}
                      <th scope="row" className="student-invoices__number">
                        {invoice.number}
                      </th>
                      <td>{issuedOn(invoice.issuedAt)}</td>
                      <td>
                        {discount > 0 ? (
                          <SaudiRiyalAmount amount={discount} />
                        ) : (
                          <span className="student-invoices__none">—</span>
                        )}
                      </td>
                      <td className="student-invoices__total">
                        {/*
                          مبلغ مالي لا سعر منتج: الهللات تبقى، والصفر يبقى
                          رقماً لا «مجاناً».
                        */}
                        <SaudiRiyalAmount amount={Number(invoice.total)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DashboardResourceState>
    </section>
  );
}
