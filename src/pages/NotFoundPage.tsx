import { ErrorStateCard } from '../components/common/ErrorStateCard'
import { PageLayout } from '../components/layout/PageLayout'

export function NotFoundPage() {
  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <ErrorStateCard
          variant="not-found"
          title="Page not found"
          description="The PasteKoRo page you requested does not exist. Use the links below to create a new Drop or find an existing one with a 6-digit code."
        />
      </div>
    </PageLayout>
  )
}
