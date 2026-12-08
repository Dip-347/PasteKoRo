import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  Info,
  KeyRound,
} from 'lucide-react'
import { PageLayout } from '../components/layout/PageLayout'
import { DROP_LIMITS } from '../constants/appConfig'
import {
  isValidAccessCode,
  sanitizeAccessCodeInput,
} from '../utils/dropValidation'

export function FindDropPage() {
  const navigate = useNavigate()
  const [digits, setDigits] = useState<string[]>(
    Array(DROP_LIMITS.accessCodeLength).fill(''),
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  const combinedCode = digits.join('')

  const focusInput = (index: number) => {
    const target = inputRefs.current[index]
    if (target) {
      target.focus()
      target.select()
    }
  }

  const handleDigitChange = (index: number, rawValue: string) => {
    if (rawValue && /\D/.test(rawValue)) {
      setErrorMessage('Access codes accept numeric digits (0–9) only.')
    } else {
      setErrorMessage(null)
    }

    const cleaned = sanitizeAccessCodeInput(rawValue)
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev]
        next[index] = ''
        return next
      })
      return
    }

    if (cleaned.length > 1) {
      const next = Array(DROP_LIMITS.accessCodeLength).fill('')
      for (let i = 0; i < cleaned.length; i += 1) {
        next[i] = cleaned[i]
      }
      setDigits(next)
      focusInput(Math.min(cleaned.length, DROP_LIMITS.accessCodeLength - 1))
      return
    }

    setDigits((prev) => {
      const next = [...prev]
      next[index] = cleaned
      return next
    })

    if (index < DROP_LIMITS.accessCodeLength - 1) {
      focusInput(index + 1)
    }
  }

  const handleKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault()
      setDigits((prev) => {
        const next = [...prev]
        next[index - 1] = ''
        return next
      })
      focusInput(index - 1)
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      focusInput(index - 1)
    } else if (
      event.key === 'ArrowRight' &&
      index < DROP_LIMITS.accessCodeLength - 1
    ) {
      event.preventDefault()
      focusInput(index + 1)
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    const pasted = event.clipboardData.getData('text')
    const cleaned = sanitizeAccessCodeInput(pasted)
    if (!cleaned) {
      setErrorMessage('Clipboard text did not contain numeric digits.')
      return
    }
    setErrorMessage(
      cleaned.length < DROP_LIMITS.accessCodeLength
        ? `Pasted ${cleaned.length} digits. Enter all ${DROP_LIMITS.accessCodeLength} digits to search.`
        : null,
    )
    const next = Array(DROP_LIMITS.accessCodeLength).fill('')
    for (let i = 0; i < cleaned.length; i += 1) {
      next[i] = cleaned[i]
    }
    setDigits(next)
    focusInput(Math.min(cleaned.length, DROP_LIMITS.accessCodeLength - 1))
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!isValidAccessCode(combinedCode)) {
      setErrorMessage(
        `Please enter a complete ${DROP_LIMITS.accessCodeLength}-digit numeric access code.`,
      )
      const firstEmpty = digits.findIndex((d) => !d)
      focusInput(firstEmpty >= 0 ? firstEmpty : 0)
      return
    }

    setErrorMessage(null)
    navigate(`/drop/${combinedCode}`)
  }

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-20 lg:px-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-indigo-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>

        <section className="mt-4 rounded-3xl border border-slate-200/90 bg-white p-7 shadow-sm sm:p-10">
          <div className="text-center">
            <div className="mx-auto flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-indigo-600/20">
              <KeyRound className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900">
              Find a Drop
            </h1>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Enter the {DROP_LIMITS.accessCodeLength}-digit numeric access code
              shared by the Creator to retrieve content.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-8">
            <fieldset>
              <legend className="sr-only">
                Six-digit numeric Drop access code
              </legend>
              <div className="mx-auto grid max-w-md grid-cols-6 gap-2 sm:gap-3">
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      inputRefs.current[index] = el
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    aria-label={`Access code digit ${index + 1} of ${DROP_LIMITS.accessCodeLength}`}
                    value={digit}
                    onChange={(event) =>
                      handleDigitChange(index, event.target.value)
                    }
                    onKeyDown={(event) => handleKeyDown(index, event)}
                    onPaste={handlePaste}
                    className={`h-14 w-full rounded-2xl border bg-slate-50/70 text-center font-mono text-2xl font-bold text-slate-900 transition-all focus:bg-white focus:outline-none focus:ring-2 sm:h-16 ${
                      errorMessage
                        ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20'
                    }`}
                  />
                ))}
              </div>
            </fieldset>

            {errorMessage && (
              <p
                role="alert"
                className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs font-medium text-rose-600 sm:text-sm"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </p>
            )}

            <div className="mx-auto mt-6 max-w-md">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              >
                <span>Find Drop</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <p className="mt-3 text-center text-xs text-slate-500">
                Numeric digits only · Active Drops expire automatically after{' '}
                {DROP_LIMITS.expirationDays} days
              </p>
            </div>
          </form>
        </section>

        {/* Dev-only UI preview shortcuts (never rendered in production builds) */}
        {import.meta.env.DEV && (
          <aside className="mt-6 rounded-2xl border border-slate-200/80 bg-white/80 p-4 text-xs text-slate-600">
            <p className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
              <span>
                <strong className="text-slate-800">
                  Dev-Only UI State Previews (Sample Data):
                </strong>{' '}
                Inspect static receiver/error layouts locally:
              </span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                to="/drop/482915?preview=demo"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:text-indigo-700"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Loaded Drop</span>
              </Link>
              <Link
                to="/expired?preview=demo"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 transition-colors hover:border-amber-300 hover:text-amber-700"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Expired Drop</span>
              </Link>
              <Link
                to="/drop/000000?preview=not-found"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 transition-colors hover:border-rose-300 hover:text-rose-700"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Invalid / Not Found</span>
              </Link>
              <Link
                to="/drop/999999?preview=error"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 transition-colors hover:border-rose-300 hover:text-rose-700"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Server Error</span>
              </Link>
            </div>
          </aside>
        )}
      </div>
    </PageLayout>
  )
}
