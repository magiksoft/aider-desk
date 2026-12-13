type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const AtmoRouterIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="AtmoRouter"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#09090B',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg viewBox="0 0 32 32" width={width * 0.6} height={height * 0.6} fill="none" xmlns="http://www.w3.org/2000/svg">
      <title>AtmoRouter</title>
      <path d="M18 5L7.5 18.2h7.2l-1.1 8.8L24 13.8h-7.2z" stroke="white" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>
);
