// Sement ichki marshrutlari AutoHisob'ning `/sement/*` marshruti ichida ishlaydi (yagona BrowserRouter).
// Eski dastur `/income` kabi ABSOLYUT yo'llardan foydalanadi — bu qatlam ularga `/sement` old qo'shimchasini
// qo'shadi (navigate, NavLink) va `useLocation().pathname` dan uni olib tashlaydi.
import { createElement } from 'react';
import {
  Routes, Route, useSearchParams,
  useNavigate as useRouterNavigate, useLocation as useRouterLocation, NavLink as RouterNavLink,
} from 'react-router-dom';

export const BASE = '/sement';
const pre = (to) => (typeof to === 'string' && to.startsWith('/') && !to.startsWith(BASE + '/') && to !== BASE
  ? BASE + (to === '/' ? '' : to) : to);

export function useNavigate() {
  const nav = useRouterNavigate();
  return (to, opts) => (typeof to === 'number' ? nav(to) : nav(pre(to), opts));
}

export function useLocation() {
  const l = useRouterLocation();
  const p = l.pathname === BASE || l.pathname.startsWith(BASE + '/') ? (l.pathname.slice(BASE.length) || '/') : l.pathname;
  return { ...l, pathname: p };
}

export function NavLink({ to, ...rest }) {
  return createElement(RouterNavLink, { to: pre(to), ...rest });
}

export { Routes, Route, useSearchParams };
