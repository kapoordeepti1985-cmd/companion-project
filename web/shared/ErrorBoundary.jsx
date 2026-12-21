import { Component } from 'react'
import { reportError } from './errors.js'

// If a page crashes, show what happened instead of a blank screen, and report it (Admin → Error log).
export default class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { reportError(error, 'react', info?.componentStack || '') }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div style={{ maxWidth: 560, margin: '4rem auto', padding: '1.5rem', fontFamily: 'system-ui, sans-serif' }}>
        <h2 style={{ marginTop: 0 }}>Something went wrong on this page</h2>
        <p>We've noted the problem. Please reload, or go back to the home page.</p>
        <p style={{ color: '#888', fontSize: '.85rem', wordBreak: 'break-word' }}>Error: {String(error.message || error).slice(0, 200)}</p>
        <button onClick={() => window.location.reload()}>Reload</button>{' '}
        <button onClick={() => { window.location.href = '/' }}>Home</button>
      </div>
    )
  }
}
