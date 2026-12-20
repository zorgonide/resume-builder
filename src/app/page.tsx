'use client';

import { useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Markdown from 'react-markdown';
import { MAX_CONTEXT_FILES, MAX_FILE_BYTES, MAX_TEXT_LENGTH, tailoringSchema, type TailoringResult } from '@/lib/contracts';
import { safeCvUrl } from '@/lib/markdown';

const CONTACT_STORAGE_KEY = 'cv-tailor-contact-v1';
const CONTACT_STORAGE_EVENT = 'cv-tailor-contact-change';
const EMPTY_CONTACT = { email: '', githubUrl: '', linkedinUrl: '' };

type ContactDetails = typeof EMPTY_CONTACT;

function parseContact(value: string): ContactDetails {
  try {
    const saved: unknown = JSON.parse(value || 'null');
    if (!saved || typeof saved !== 'object') return EMPTY_CONTACT;
    const values = saved as Record<string, unknown>;
    return {
      email: typeof values.email === 'string' ? values.email : '',
      githubUrl: typeof values.githubUrl === 'string' ? values.githubUrl : '',
      linkedinUrl: typeof values.linkedinUrl === 'string' ? values.linkedinUrl : '',
    };
  } catch {
    return EMPTY_CONTACT;
  }
}

function subscribeToContact(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(CONTACT_STORAGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(CONTACT_STORAGE_EVENT, onStoreChange);
  };
}

function contactSnapshot() {
  try {
    return localStorage.getItem(CONTACT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export default function Home() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [contextFiles, setContextFiles] = useState<File[]>([]);
  const [fallbackContact, setFallbackContact] = useState<ContactDetails | null>(null);
  const savedContact = useSyncExternalStore(subscribeToContact, contactSnapshot, () => '');
  const contact = fallbackContact ?? parseContact(savedContact);
  const [job, setJob] = useState('');
  const [result, setResult] = useState<TailoringResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<'docx' | 'pdf' | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const resultRef = useRef<HTMLElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  function updateContact(field: keyof ContactDetails, value: string) {
    const nextContact = { ...contact, [field]: value };
    setFallbackContact(null);
    try {
      localStorage.setItem(CONTACT_STORAGE_KEY, JSON.stringify(nextContact));
      window.dispatchEvent(new Event(CONTACT_STORAGE_EVENT));
    } catch {
      setFallbackContact(nextContact);
    }
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!file) return setError('Choose your PDF or DOCX CV first.');
    if (contextFiles.reduce((total, entry) => total + entry.size, file.size) > MAX_FILE_BYTES) {
      return setError('All files combined must be 3 MB or smaller.');
    }
    setBusy(true);
    const body = new FormData();
    body.set('cv', file);
    for (const entry of contextFiles) body.append('context', entry);
    if (contact.email.trim()) body.set('email', contact.email.trim());
    if (contact.githubUrl.trim()) body.set('githubUrl', contact.githubUrl.trim());
    if (contact.linkedinUrl.trim()) body.set('linkedinUrl', contact.linkedinUrl.trim());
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
      setCopyStatus('');
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function copyMessage() {
    const field = messageRef.current;
    if (!field?.value.trim()) return;
    try {
      await navigator.clipboard.writeText(field.value);
      setCopyStatus('Copied to clipboard.');
    } catch {
      field.focus();
      field.select();
      setCopyStatus('Clipboard access is unavailable. Copy the selected text manually.');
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
                PDF or DOCX. Scanned PDFs need OCR first.
              </p>
              <div className='contact-fields' aria-labelledby='contact-heading'>
                <h3 id='contact-heading' className='field-label'>
                  Contact details (optional)
                </h3>
                <p className='field-help'>Saved only in this browser and used to update the CV header.</p>
                <label className='field-label' htmlFor='email'>
                  Email
                </label>
                <input
                  id='email'
                  name='email'
                  className='text-input'
                  type='email'
                  autoComplete='email'
                  maxLength={2048}
                  value={contact.email}
                  disabled={busy}
                  onChange={(event) => updateContact('email', event.target.value)}
                />
                <label className='field-label' htmlFor='github-url'>
                  GitHub URL
                </label>
                <input
                  id='github-url'
                  name='githubUrl'
                  className='text-input'
                  type='url'
                  autoComplete='url'
                  inputMode='url'
                  maxLength={2048}
                  placeholder='https://github.com/username'
                  value={contact.githubUrl}
                  disabled={busy}
                  onChange={(event) => updateContact('githubUrl', event.target.value)}
                />
                <label className='field-label' htmlFor='linkedin-url'>
                  LinkedIn URL
                </label>
                <input
                  id='linkedin-url'
                  name='linkedinUrl'
                  className='text-input'
                  type='url'
                  autoComplete='url'
                  inputMode='url'
                  maxLength={2048}
                  placeholder='https://www.linkedin.com/in/username'
                  value={contact.linkedinUrl}
                  disabled={busy}
                  onChange={(event) => updateContact('linkedinUrl', event.target.value)}
                />
              </div>
              <label className='field-label' htmlFor='context-files'>
                Supporting documents (optional)
              </label>
              <div className='file-field'>
                <input
                  id='context-files'
                  type='file'
                  accept='.pdf,.docx'
                  multiple
                  disabled={busy || contextFiles.length >= MAX_CONTEXT_FILES}
                  aria-describedby='context-help'
                  onChange={(event) => {
                    const selected = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    if (!selected.length) return;
                    const nextFiles = [...contextFiles];
                    for (const entry of selected) {
                      if (
                        !nextFiles.some(
                          (previous) => previous.name === entry.name && previous.size === entry.size && previous.lastModified === entry.lastModified,
                        )
                      ) {
                        nextFiles.push(entry);
                      }
                    }
                    if (nextFiles.length > MAX_CONTEXT_FILES) return setError(`Choose up to ${MAX_CONTEXT_FILES} context files.`);
                    if (nextFiles.some((entry) => !/\.(pdf|docx)$/i.test(entry.name))) return setError('Choose PDF or DOCX files for additional context.');
                    if (nextFiles.reduce((total, entry) => total + entry.size, file?.size ?? 0) > MAX_FILE_BYTES) {
                      return setError('All files combined must be 3 MB or smaller.');
                    }
                    setContextFiles(nextFiles);
                    setResult(null);
                    setError('');
                  }}
                />
              </div>
              <p className='field-help' id='context-help'>
                Up to {MAX_CONTEXT_FILES} additional PDF or DOCX files. 3 MB total including your CV.
              </p>
              {contextFiles.length > 0 && (
                <ul className='context-files' aria-label='Attached supporting documents'>
                  {contextFiles.map((entry, index) => (
                    <li key={`${entry.name}:${entry.size}:${entry.lastModified}`}>
                      <span>{entry.name}</span>
                      <button
                        type='button'
                        className='secondary-button'
                        disabled={busy}
                        aria-label={`Remove ${entry.name}`}
                        onClick={() => {
                          setContextFiles(contextFiles.filter((_, position) => position !== index));
                          setResult(null);
                          setError('');
                        }}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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
                <section className='hiring-message no-print' aria-labelledby='hiring-message-heading'>
                  <label id='hiring-message-heading' className='field-label' htmlFor='hiring-message'>
                    Message to the hiring team
                  </label>
                  <textarea
                    id='hiring-message'
                    ref={messageRef}
                    className='job-input hiring-message-input'
                    value={result.hiringMessage}
                    onChange={(event) => {
                      setResult({ ...result, hiringMessage: event.target.value });
                      setCopyStatus('');
                    }}
                  />
                  <div className='hiring-message-actions'>
                    <button type='button' className='secondary-button' onClick={copyMessage} disabled={!result.hiringMessage.trim()}>
                      Copy message
                    </button>
                    <span className='field-help' role='status'>
                      {copyStatus}
                    </span>
                  </div>
                </section>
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
                {!busy && <p>You can edit and download your CV, and copy a message for the hiring team.</p>}
              </div>
            )}
          </section>
        </div>
      </main>
      <footer className='no-print'>
        Files aren&apos;t saved by this app. Extracted document text and the job description are sent through Vercel AI Gateway to its model provider.
      </footer>
    </div>
  );
}
