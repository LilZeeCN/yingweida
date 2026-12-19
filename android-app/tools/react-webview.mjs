// The app already loads React 18 as a UMD script before its feature bundles.
const React = window.React;
export const {
  Fragment,
  useEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
  useLayoutEffect,
  useContext,
  createContext,
  forwardRef,
  useId,
  useImperativeHandle,
  Children,
  cloneElement,
  isValidElement,
} = React;
export default React;

export function jsx(type, props, key) {
  return React.createElement(type, key === undefined ? props : { ...props, key });
}

export { jsx as jsxs };
