import { Suspense } from 'react';

async function LoginError({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  return (
    (await searchParams).error === '1' && (
      <p className='error-banner' role='alert'>
        Incorrect password.
      </p>
    )
  );
}

export default function Login({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  return (
    <div className='app-shell'>
      <main>
        <section className='intro'>
          <h1>CV tailor</h1>
        </section>
        <section className='input-panel login-panel' aria-labelledby='login-heading'>
          <h2 id='login-heading'>Sign in</h2>
          <form action='/api/auth/login' method='post'>
            <label className='field-label' htmlFor='password'>
              App password
            </label>
            <input id='password' name='password' className='password-input' type='password' autoComplete='current-password' maxLength={1024} required />
            <Suspense fallback={null}>
              <LoginError searchParams={searchParams} />
            </Suspense>
            <button type='submit' className='primary-button'>
              Sign in
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
