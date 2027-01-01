import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '../../../../App';
import '../../../../styles.css';

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) { return { error: error.message || 'The interface could not be rendered.' }; }
  render() {
    if (this.state.error) return (
      <main style={{ padding: 24, color: '#b42318', background: '#fff', minHeight: '100vh', boxSizing: 'border-box' }}>
        <h1>Buildex could not display this screen</h1>
        <p>{this.state.error}</p>
        <button onClick={() => window.location.reload()}>Reload application</button>
      </main>
    );
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
