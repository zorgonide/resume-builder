'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Markdown from 'react-markdown';
import { MAX_FILE_BYTES, MAX_TEXT_LENGTH, tailoringSchema, type TailoringResult } from '@/lib/contracts';
import { safeCvUrl } from '@/lib/markdown';

export default function Home() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState('');
  const [result, setResult] = useState<TailoringResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<'docx' | 'pdf' | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const resultRef = useRef<HTMLElement>(null);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!file) return setError('Choose your PDF or DOCX CV first.');
    if (file.size > MAX_FILE_BYTES) return setError('Your CV must be 3 MB or smaller.');
    setBusy(true);
    const body = new FormData();
    body.set('cv', file);
    body.set('jobDescription', job);
    try {
      const response = await fetch('/api/tailor', { method: 'POST', body });
      if (response.status === 401) {
        router.replace('/login');
        return;
      }
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error(`The server returned an unexpected response (HTTP ${response.status}). Check the server is running, then try again.`);
      }
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Could not tailor your CV. Please try again.');
      }
      setResult(tailoringSchema.parse(await response.json()));
      setEditing(false);
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function download(format: 'docx' | 'pdf') {
    if (!result) return;
    setDownloading(format);
    setError('');
    try {
      const blob =
        format === 'pdf'
          ? await (await import('@/lib/pdf')).createCvPdf(result.cv)
          : await (await import('@/lib/document')).createCvDocument(result.cv, 'markdown');
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `AmmarKhurshidResume.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(`Saving the ${format === 'pdf' ? 'PDF' : 'Word document'} failed. Please try again.`);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className='app-shell'>
      <main>
        <section className='intro no-print'>
          <h1>CV tailor</h1>
          <p>Upload your CV, paste a job description, and get a draft to review.</p>
          {process.env.NODE_ENV === 'production' && (
            <form action='/api/auth/logout' method='post'>
              <button type='submit' className='secondary-button'>
                Sign out
              </button>
            </form>
          )}
        </section>
        <div className='workspace'>
          <section className='input-panel no-print' aria-labelledby='input-heading'>
            <h2 id='input-heading'>Your inputs</h2>
            <form onSubmit={generate}>
              <label className='field-label' htmlFor='cv'>
                CV
              </label>
              <div className='file-field'>
                <input
                  id='cv'
                  name='cv'
                  type='file'
                  accept='.pdf,.docx'
                  required
                  disabled={busy}
                  aria-label='Upload your CV as PDF or DOCX'
                  aria-describedby='file-help'
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    setResult(null);
                    setError('');
                  }}
                />
              </div>
              <p className='field-help' id='file-help'>
                PDF or DOCX, up to 3 MB. Scanned PDFs need OCR first.
              </p>
              <label className='field-label' htmlFor='job'>
                Job description
              </label>
              <textarea
                id='job'
                name='jobDescription'
                className='job-input'
                placeholder='Paste the responsibilities and requirements here.'
                value={job}
                onChange={(event) => {
                  setJob(event.target.value);
                  setResult(null);
                }}
                minLength={50}
                maxLength={MAX_TEXT_LENGTH}
                required
                disabled={busy}
              />
              <div className='field-footnote'>
                <span>At least 50 characters</span>
                <span>
                  {job.length.toLocaleString()} / {MAX_TEXT_LENGTH.toLocaleString()}
                </span>
              </div>
              <button type='submit' className='primary-button' disabled={busy || !file || job.trim().length < 50}>
                {busy ? 'Tailoring...' : 'Tailor my CV'}
              </button>
              {error && (
                <div className='error-banner' role='alert'>
                  {error}
                </div>
              )}
            </form>
          </section>
          <section ref={resultRef} className='result-panel' aria-labelledby='result-heading' aria-busy={busy}>
            <h2 id='result-heading' className='no-print'>
              Your draft
            </h2>
            {result ? (
              <>
                <div className='result-toolbar no-print'>
                  <div className='view-switch' role='group' aria-label='Draft view'>
                    <button type='button' aria-pressed={!editing} onClick={() => setEditing(false)}>
                      Preview
                    </button>
                    <button type='button' aria-pressed={editing} onClick={() => setEditing(true)}>
                      Edit
                    </button>
                  </div>
                  <div className='export-actions'>
                    <button className='secondary-button' onClick={() => download('pdf')} disabled={downloading !== null || result.cv.trim().length < 50}>
                      {downloading === 'pdf' ? 'Saving...' : 'Save PDF'}
                    </button>
                    <button className='secondary-button' onClick={() => download('docx')} disabled={downloading !== null || result.cv.trim().length < 50}>
                      {downloading === 'docx' ? 'Saving...' : 'Save Word'}
                    </button>
                  </div>
                </div>
                <p className='review-note no-print'>Check the draft and any flagged assumptions before applying.</p>
                {editing && (
                  <>
                    <p id='markdown-help' className='markdown-help no-print'>
                      Formatting: # heading, **bold**, *italic*, - bullet. Switch to Preview to see the result.
                    </p>
                    <textarea
                      aria-label='Edit your tailored CV'
                      aria-describedby='markdown-help'
                      className='cv-editor no-print'
                      value={result.cv}
                      maxLength={MAX_TEXT_LENGTH}
                      onChange={(event) => setResult({ ...result, cv: event.target.value })}
                    />
                  </>
                )}
                <article className={`cv-paper markdown-preview ${editing ? 'print-only' : ''}`} aria-label='Tailored CV'>
                  <Markdown skipHtml urlTransform={safeCvUrl} components={{ img: ({ alt }) => <span>{alt}</span> }}>
                    {result.cv}
                  </Markdown>
                </article>
                <div className='feedback-grid no-print'>
                  <div>
                    <h3>What changed</h3>
                    <ul>
                      {result.changes.map((change, index) => (
                        <li key={index}>{change}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3>Requirements not evidenced</h3>
                    {result.gaps.length ? (
                      <ul>
                        {result.gaps.map((gap, index) => (
                          <li key={index}>{gap}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>No specific gaps were flagged. This is not a guarantee of suitability.</p>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className='empty-result' role='status' aria-live='polite'>
                <p>{busy ? 'Working on your CV. This can take up to a minute.' : 'Your tailored CV will appear here.'}</p>
                {!busy && <p>You can edit it or download it as a Word document or PDF.</p>}
              </div>
            )}
          </section>
        </div>
      </main>
      <footer className='no-print'>Files aren&apos;t saved by this app. AI processing uses Vercel AI Gateway and its model provider.</footer>
    </div>
  );
}
