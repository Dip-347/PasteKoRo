import { Link, useSearchParams } from 'react-router-dom'
import { Info, PlusCircle } from 'lucide-react'
import { ErrorStateCard } from '../components/common/ErrorStateCard'
import { PageLayout } from '../components/layout/PageLayout'
import { DROP_LIMITS } from '../constants/appConfig'

export function ExpiredDropPage() {
  const [searchParams] = useSearchParams()
  const isPreview = import.meta.env.DEV && searchParams.get('preview') === 'demo'

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-20 lg:px-8">
        {isPreview && (
          <div
            role="status"
            className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p>
              <strong>UI Preview Mode:</strong> Showing the dedicated Expired
              Drop page design.
            </p>
          </div>
        )}

        <ErrorStateCard
          variant="expired"
          title="This Drop has expired"
          description={`All PasteKoRo Drops have a fixed ${DROP_LIMITS.expirationDays}-day lifetime. Once expired, the access code stops working and all associated text, photos, and files are permanently deleted.`}
          extraActions={
            <Link
              to="/create"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Create a New Drop</span>
            </Link>
          }
        />
      </div>
    </PageLayout>
  )
}
