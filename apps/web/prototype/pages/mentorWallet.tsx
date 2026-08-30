import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";
import "./mentorWallet.css";

/**
 * محفظة المرشد.
 *
 * ## لماذا لم تكن موجودة
 *
 * كانت المحفظة **نموذجاً ميّتاً**: لا سطر في المنصة كلّها يقيّدها أو يخصم
 * منها، والكتابة الوحيدة تُنشئ صفّاً فارغاً عند تغيير الدور. فالرصيد صفر
 * والحركات فارغة بحكم البناء لا بحكم غياب البيانات — وشاشة كهذه تعرض
 * «٠٫٠٠ ﷼» لكل مستخدم إلى الأبد.
 *
 * فصار الخادم يقيّد حصّة المرشد عند تسوية الدفعة ويعكسها عند الاسترداد،
 * وحينها فقط صار للشاشة ما تعرضه.
 */

type Wallet = { balance: string | number; currency: string };
type Txn = {
  id: string;
  type: "CREDIT" | "DEBIT" | string;
  amount: string | number;
  description: string | null;
  referenceId: string | null;
  createdAt: string;
};

const EMPTY_WALLET: Wallet = { balance: 0, currency: "SAR" };
const NO_TXNS: Txn[] = [];
const noRows = (rows: Txn[]) => rows.length === 0;

function movedOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "arab",
  }).format(date);
}

export function MentorWallet() {
  const wallet = useBackendResource<Wallet>({
    path: "/wallet",
    initial: EMPTY_WALLET,
    // المحفظة تُنشأ عند الطلب، فلا تكون «فارغة» أبداً — الصفر رصيد لا غياب.
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل رصيدك.",
  });
  const transactions = useBackendResource<Txn[]>({
    path: "/wallet/transactions",
    initial: NO_TXNS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل حركات المحفظة.",
  });

  return (
    <Container>
      <PageHeader
        title="محفظتي"
        meta="حصّتك من كل عملية بيع، وحركاتها."
      />

      <Card className="admin-card mentor-wallet__summary">
        <p className="mentor-wallet__label">الرصيد الحالي</p>
        <p className="mentor-wallet__balance">
          {wallet.status === "loading" ? (
            <span className="mentor-wallet__pending">جارٍ التحميل…</span>
          ) : wallet.status === "error" ? (
            <span className="mentor-wallet__pending">{wallet.error}</span>
          ) : (
            /*
             * مبلغ مالي لا سعر منتج: الهللات تبقى، والصفر يبقى رقماً — «مجاناً»
             * في خانة رصيد جملة بلا معنى.
             */
            <SaudiRiyalAmount amount={Number(wallet.data.balance)} />
          )}
        </p>
        <p className="mentor-wallet__note">
          تُقيَّد حصّتك تلقائياً عند تأكيد كل عملية بيع، وتُعكس إن استُرد
          المبلغ للعميل.
        </p>
      </Card>

      <Card className="admin-card">
        <div className="mentor-card__head">
          <h3>الحركات</h3>
        </div>

        <DashboardResourceState
          state={transactions}
          onRetry={transactions.retry}
          emptyTitle="لا حركات بعد"
          emptyDescription="تظهر هنا حصّتك من كل عملية بيع فور تأكيدها."
        >
          {(rows) => (
            <>
              <p className="admin-toolbar__count" aria-live="polite">
                {formatArNumber(rows.length)} حركة
              </p>
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th scope="col">التاريخ</th>
                      <th scope="col">البيان</th>
                      <th scope="col">النوع</th>
                      <th scope="col">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const credit = row.type === "CREDIT";
                      return (
                        <tr key={row.id}>
                          <td>{movedOn(row.createdAt)}</td>
                          <td>{row.description ?? "—"}</td>
                          <td>
                            <span
                              className={`admin-pill admin-pill--${credit ? "ok" : "danger"}`}
                            >
                              {credit ? "إيداع" : "خصم"}
                            </span>
                          </td>
                          <td
                            className={`mentor-wallet__amount mentor-wallet__amount--${credit ? "in" : "out"}`}
                          >
                            {/*
                              الإشارة نصّية لا لونية وحدها: من لا يميّز الألوان
                              يحتاج أن يعرف الاتجاه، وهو هنا فرق بين دخل وخصم.
                            */}
                            <span aria-hidden>{credit ? "+" : "−"}</span>
                            <span className="visually-hidden">
                              {credit ? "إيداع" : "خصم"}
                            </span>{" "}
                            <SaudiRiyalAmount amount={Number(row.amount)} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </DashboardResourceState>
      </Card>
    </Container>
  );
}
