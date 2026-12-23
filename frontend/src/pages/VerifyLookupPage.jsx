import { useState } from 'react'
import { FaSearch } from 'react-icons/fa'
import { Link, useNavigate } from 'react-router-dom'

const VerifyLookupPage = () => {
  const navigate = useNavigate()
  const [certificateId, setCertificateId] = useState('')

  const onSubmit = (event) => {
    event.preventDefault()
    const trimmed = certificateId.trim()
    if (trimmed) {
      navigate(`/verify/${encodeURIComponent(trimmed)}`)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="glass-panel w-full max-w-lg rounded-3xl border border-slate-200/70 p-6 md:p-8">
        <p className="text-xs uppercase tracking-[0.25em] text-brand-700">Public Verification</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">Verify a certificate</h1>
        <p className="mt-2 text-sm text-slate-600">
          Scan the QR code on the certificate, or enter the certificate ID printed on it.
        </p>

        <form onSubmit={onSubmit} className="mt-6 space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-slate-700">Certificate ID</span>
            <input
              type="text"
              required
              maxLength={64}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              value={certificateId}
              onChange={(event) => setCertificateId(event.target.value)}
              placeholder="For example TC7K2M9QXW4PB"
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm uppercase text-slate-700 outline-none transition placeholder:normal-case focus:border-brand-600"
            />
          </label>
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            <FaSearch /> Verify certificate
          </button>
        </form>

        <Link to="/" className="mt-5 inline-block text-sm font-semibold text-brand-700 hover:underline">
          Back to TrueCert
        </Link>
      </div>
    </div>
  )
}

export default VerifyLookupPage
