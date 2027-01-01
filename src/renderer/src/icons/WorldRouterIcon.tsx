type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const WorldRouterIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="WorldRouter"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#111827',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg viewBox="0 0 24 24" width={width * 0.55} height={height * 0.55} fill="none" stroke="#F9FAFB" strokeWidth="1.6" xmlns="http://www.w3.org/2000/svg">
      <title>WorldRouter</title>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  </div>
);
