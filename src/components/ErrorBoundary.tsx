import { Component, type ReactNode } from 'react'

/** Shows a way out instead of a blank screen if something goes wrong while drawing the app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="screen">
        <section className="card" style={{ marginTop: '2rem' }}>
          <h2>Something went wrong</h2>
          <p>Your progress is saved on this device. Reopening the app usually fixes this.</p>
          <p className="muted small">{this.state.error.message}</p>
          <button
            className="btn primary block"
            onClick={() => {
              location.hash = '#/'
              location.reload()
            }}
          >
            Reopen the app
          </button>
        </section>
      </main>
    )
  }
}
