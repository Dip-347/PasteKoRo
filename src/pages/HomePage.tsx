import { useState } from 'react'
import { PhaseNoticeModal } from '../components/common/PhaseNoticeModal'
import { AboutSection } from '../components/home/AboutSection'
import { ActionCards } from '../components/home/ActionCards'
import { HeroSection } from '../components/home/HeroSection'
import { HowItWorksSection } from '../components/home/HowItWorksSection'
import { Footer } from '../components/layout/Footer'
import { Header } from '../components/layout/Header'
import type { PlannedFeatureAction } from '../types/drop'

export function HomePage() {
  const [selectedAction, setSelectedAction] =
    useState<PlannedFeatureAction | null>(null)

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Header onSelectAction={setSelectedAction} />
      <main className="flex-1">
        <HeroSection />
        <ActionCards onSelectAction={setSelectedAction} />
        <HowItWorksSection />
        <AboutSection />
      </main>
      <Footer />
      <PhaseNoticeModal
        action={selectedAction}
        onClose={() => setSelectedAction(null)}
      />
    </div>
  )
}
