// Top of the user app: checks if you're logged in, then shows the login page (AuthPage) or the chat app (ChatApp).
// Also shows the cookie notice on both.
import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import AuthPage from './components/AuthPage';
import ChatApp from './components/ChatApp';
import CookieConsent from './components/CookieConsent';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  useEffect(() => {
    if (!getToken()) return;
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch((err) => {
        if (err.status === 401 || err.status === 403) setToken(null);
        if (err.status === 403) alert(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  if (loading) return <div className="splash"><img src="/logo.svg" alt="" width="72" height="72" /><span>Chat Net</span></div>;
  if (!user) return (<>
    <AuthPage onAuth={setUser} />
    <CookieConsent />
  </>);
  return (<>
    <ChatApp me={user} onLogout={logout} onUserUpdate={setUser} />
    <CookieConsent />
  </>);
}
