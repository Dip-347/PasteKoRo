import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { AboutSection } from '../components/home/AboutSection'
import { ActionCards } from '../components/home/ActionCards'
import { HeroSection } from '../components/home/HeroSection'
import { HowItWorksSection } from '../components/home/HowItWorksSection'
import { PageLayout } from '../components/layout/PageLayout'

export function HomePage() {
  const { hash } = useLocation()

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0 })
      return
    }
    const targetId = hash.replace(/^#/, '')
    const element = document.getElementById(targetId)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  }, [hash])

  return (
    <PageLayout>
      <HeroSection />
      <ActionCards />
      <HowItWorksSection />
      <AboutSection />
    </PageLayout>
  )
}
