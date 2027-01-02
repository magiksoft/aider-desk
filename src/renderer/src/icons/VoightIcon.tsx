type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const VoightIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="Voight"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#0A0A0B',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg viewBox="0 0 24 24" width={width * 0.6} height={height * 0.6} xmlns="http://www.w3.org/2000/svg">
      <title>Voight</title>
      <path d="M3.7 3H20.3M2.8 4.5L11 19M21.2 4.5L13 19" fill="none" stroke="#EDEDF0" strokeWidth="1.5" />
    </svg>
  </div>
);
