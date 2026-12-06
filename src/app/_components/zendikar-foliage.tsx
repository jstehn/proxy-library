const CANOPY_TL_CLASS = [
  "zendikar-vine-sway absolute -top-2 -left-2 opacity-80",
  "h-[300px] w-[235px] sm:h-[400px] sm:w-[310px] lg:h-[460px] lg:w-[360px]",
].join(" ");

const CANOPY_TR_CLASS = [
  "zendikar-vine-sway-delayed absolute -top-2 -right-2 opacity-80",
  "h-[290px] w-[235px] sm:h-[385px] sm:w-[310px] lg:h-[440px] lg:w-[360px]",
].join(" ");

const FERN_BL_CLASS = [
  "absolute -bottom-2 -left-2 opacity-75",
  "h-[200px] w-[250px] sm:h-[260px] sm:w-[325px] lg:h-[320px] lg:w-[400px]",
].join(" ");

const HEDRON_BR_CLASS = [
  "absolute -right-2 -bottom-2 opacity-75",
  "h-[200px] w-[240px] sm:h-[260px] sm:w-[310px] lg:h-[320px] lg:w-[380px]",
].join(" ");

function CanopyGradients(props: {
  suffix: string;
  vineX1: number;
  vineY2: number;
  vineEndOpacity: number;
  leafX1: number;
  leafX2: number;
}) {
  return (
    <defs>
      <linearGradient
        id={`z-vine-${props.suffix}`}
        x1={props.vineX1}
        y1="0"
        x2="180"
        y2={props.vineY2}
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stopColor="#1c6134" />
        <stop offset="55%" stopColor="#2ea855" />
        <stop offset="100%" stopColor="#4cd471" stopOpacity={props.vineEndOpacity} />
      </linearGradient>
      <linearGradient
        id={`z-leaf-dark-${props.suffix}`}
        x1={props.leafX1}
        y1="0"
        x2={props.leafX2}
        y2="1"
      >
        <stop offset="0%" stopColor="#144726" />
        <stop offset="100%" stopColor="#298a47" />
      </linearGradient>
      <linearGradient
        id={`z-leaf-bright-${props.suffix}`}
        x1={props.leafX1}
        y1="0"
        x2={props.leafX2}
        y2="1"
      >
        <stop offset="0%" stopColor="#258042" />
        <stop offset="100%" stopColor="#66e08a" />
      </linearGradient>
    </defs>
  );
}

/**
 * Layered botanical SVG overlay for the Zendikar plane theme: draping canopy vines,
 * curling tendrils, jungle ferns, broad foliage, and a vine-wrapped hedron.
 * Rendered inside `ThemeBackdrop` (`aria-hidden`, `pointer-events-none`) so it respects
 * palette-only mode and `forced-colors: active` automatically.
 */
export function ZendikarFoliage() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Top-left draping canopy vines & leaves */}
      <svg
        viewBox="0 0 360 460"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={CANOPY_TL_CLASS}
      >
        <CanopyGradients
          suffix="tl"
          vineX1={0}
          vineY2={420}
          vineEndOpacity={0.65}
          leafX1={0}
          leafX2={1}
        />

        {/* Canopy foliage silhouette behind the vines */}
        <path
          d="M-10 -10 C40 10, 95 25, 165 8 C130 48, 88 70, 35 88 C65 110, 52 152, 12 185 L-10 185 Z"
          fill="#0f331c"
          opacity="0.72"
        />

        {/* Primary cascading left vine */}
        <path
          d="M28 -6 C24 62, 58 118, 42 192 C28 258, 56 318, 34 405 C28 426, 20 442, 16 452"
          stroke="url(#z-vine-tl)"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {/* Secondary sweeping canopy vine */}
        <path
          d="M112 -8 C108 42, 148 86, 128 148 C114 192, 138 232, 118 278"
          stroke="url(#z-vine-tl)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {/* Tertiary outer vine draping from top */}
        <path
          d="M218 -6 C214 34, 242 64, 224 106 C214 130, 228 152, 214 176"
          stroke="url(#z-vine-tl)"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.85"
        />

        {/* Curling spiral tendrils */}
        <path
          d="M42 192 C68 188, 86 202, 82 218 C78 230, 62 228, 64 216 C66 208, 74 210, 72 216"
          stroke="#4cd471"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.75"
        />
        <path
          d="M128 148 C154 142, 174 156, 168 172 C164 182, 150 180, 152 170"
          stroke="#4cd471"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M44 316 C70 314, 84 328, 76 342 C70 350, 58 346, 62 336"
          stroke="#52d1d6"
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.55"
        />

        {/* Leaves along primary left vine */}
        <g fill="url(#z-leaf-dark-tl)">
          <path d="M32 48 C62 34, 86 48, 74 72 C56 76, 38 66, 32 48 Z" />
          <path d="M48 118 C16 106, -2 128, 12 152 C32 152, 46 138, 48 118 Z" />
          <path d="M40 218 C72 204, 96 222, 82 246 C62 248, 46 236, 40 218 Z" />
          <path d="M46 284 C16 274, 0 296, 14 318 C32 318, 44 304, 46 284 Z" />
          <path d="M38 358 C66 346, 84 364, 70 384 C54 384, 42 374, 38 358 Z" />
        </g>

        {/* Sunlit brighter leaves & veins */}
        <g fill="url(#z-leaf-bright-tl)">
          <path d="M36 86 C64 72, 90 88, 78 110 C58 114, 42 102, 36 86 Z" />
          <path d="M44 162 C76 146, 102 162, 88 186 C68 188, 50 178, 44 162 Z" />
          <path d="M36 252 C10 242, -4 260, 10 280 C26 280, 36 268, 36 252 Z" />
          <path d="M34 398 C56 392, 68 408, 54 424 C42 422, 34 412, 34 398 Z" />

          {/* Leaves on secondary vine */}
          <path d="M114 36 C144 22, 168 36, 154 60 C136 62, 120 52, 114 36 Z" />
          <path d="M132 84 C102 74, 84 92, 98 114 C116 114, 130 102, 132 84 Z" />
          <path d="M132 132 C162 118, 184 134, 170 156 C152 158, 138 146, 132 132 Z" />
          <path d="M124 190 C96 182, 82 200, 96 220 C112 220, 122 208, 124 190 Z" />
          <path d="M126 238 C150 230, 166 244, 152 262 C138 262, 128 252, 126 238 Z" />

          {/* Leaves on tertiary vine */}
          <path d="M218 32 C244 20, 264 34, 252 54 C236 56, 224 46, 218 32 Z" />
          <path d="M228 74 C202 66, 188 82, 200 100 C216 100, 226 90, 228 74 Z" />
          <path d="M222 124 C244 116, 258 130, 246 146 C234 146, 224 138, 222 124 Z" />
        </g>

        {/* Subtle glowing jungle spores */}
        <circle cx="94" cy="126" r="2.5" fill="#7ee89b" opacity="0.65" />
        <circle cx="176" cy="96" r="2" fill="#52d1d6" opacity="0.55" />
        <circle cx="76" cy="288" r="2.2" fill="#7ee89b" opacity="0.55" />
        <circle cx="150" cy="212" r="1.8" fill="#52d1d6" opacity="0.5" />
      </svg>

      {/* Top-right draping canopy vines & hanging fern */}
      <svg
        viewBox="0 0 360 440"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={CANOPY_TR_CLASS}
      >
        <CanopyGradients
          suffix="tr"
          vineX1={360}
          vineY2={410}
          vineEndOpacity={0.6}
          leafX1={1}
          leafX2={0}
        />

        {/* Canopy foliage silhouette */}
        <path
          d="M370 -10 C318 12, 260 28, 195 10 C228 46, 272 68, 326 88 C298 112, 314 150, 352 182 L370 182 Z"
          fill="#0f331c"
          opacity="0.72"
        />

        {/* Primary cascading right vine */}
        <path
          d="M332 -6 C336 60, 302 118, 318 190 C332 254, 304 316, 326 392 C332 414, 340 428, 344 436"
          stroke="url(#z-vine-tr)"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {/* Secondary draping vine */}
        <path
          d="M244 -8 C248 44, 212 92, 234 156 C246 196, 224 236, 242 276"
          stroke="url(#z-vine-tr)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Inner short vine */}
        <path
          d="M150 -6 C154 32, 130 62, 146 104 C154 126, 142 146, 152 164"
          stroke="url(#z-vine-tr)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.8"
        />

        {/* Curling tendrils */}
        <path
          d="M318 190 C292 186, 274 202, 278 218 C282 228, 298 226, 296 214"
          stroke="#4cd471"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.75"
        />
        <path
          d="M234 156 C206 150, 190 166, 196 180 C202 190, 214 186, 212 176"
          stroke="#52d1d6"
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.6"
        />

        {/* Darker leaves */}
        <g fill="url(#z-leaf-dark-tr)">
          <path d="M328 52 C298 38, 274 52, 286 76 C304 80, 322 70, 328 52 Z" />
          <path d="M312 122 C344 110, 362 132, 348 156 C328 156, 314 142, 312 122 Z" />
          <path d="M320 220 C288 206, 264 224, 278 248 C298 250, 314 238, 320 220 Z" />
          <path d="M314 290 C344 280, 360 302, 346 324 C328 324, 316 310, 314 290 Z" />
        </g>

        {/* Sunlit brighter leaves */}
        <g fill="url(#z-leaf-bright-tr)">
          <path d="M324 90 C294 76, 270 92, 282 114 C302 118, 318 106, 324 90 Z" />
          <path d="M316 164 C284 150, 258 166, 272 190 C292 192, 310 182, 316 164 Z" />
          <path d="M324 256 C350 246, 364 264, 350 284 C334 284, 324 272, 324 256 Z" />
          <path d="M322 356 C294 346, 278 364, 292 384 C308 384, 318 372, 322 356 Z" />

          {/* Secondary vine leaves */}
          <path d="M242 40 C212 26, 188 40, 202 64 C220 66, 236 56, 242 40 Z" />
          <path d="M226 92 C256 82, 274 100, 260 122 C242 122, 228 110, 226 92 Z" />
          <path d="M230 144 C202 132, 180 148, 194 170 C212 172, 224 160, 230 144 Z" />
          <path d="M236 202 C262 194, 276 212, 262 232 C246 232, 238 220, 236 202 Z" />

          {/* Inner vine leaves */}
          <path d="M148 34 C122 24, 106 38, 118 56 C132 58, 144 48, 148 34 Z" />
          <path d="M142 82 C166 74, 180 90, 168 108 C154 108, 144 98, 142 82 Z" />
        </g>

        <circle cx="266" cy="134" r="2.2" fill="#7ee89b" opacity="0.6" />
        <circle cx="188" cy="108" r="2" fill="#52d1d6" opacity="0.55" />
        <circle cx="282" cy="296" r="2.2" fill="#7ee89b" opacity="0.5" />
      </svg>

      {/* Bottom-left lush jungle ferns & broad foliage */}
      <svg
        viewBox="0 0 400 320"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={FERN_BL_CLASS}
      >
        <defs>
          <linearGradient
            id="z-fern-bl"
            x1="0"
            y1="320"
            x2="320"
            y2="60"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0e361c" />
            <stop offset="55%" stopColor="#1e753c" />
            <stop offset="100%" stopColor="#4cd471" />
          </linearGradient>
          <linearGradient
            id="z-broad-bl"
            x1="0"
            y1="320"
            x2="220"
            y2="110"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0c2b17" />
            <stop offset="100%" stopColor="#268545" />
          </linearGradient>
        </defs>

        {/* Broad sweeping jungle leaves */}
        <path
          d="M-10 330 C12 220, 62 125, 160 88 C132 162, 108 235, 86 330 Z"
          fill="url(#z-broad-bl)"
          opacity="0.82"
        />
        <path
          d="M-10 330 C48 250, 132 192, 244 176 C198 232, 152 280, 128 330 Z"
          fill="#154d29"
          opacity="0.78"
        />
        <path
          d="M20 330 C92 276, 186 248, 302 258 C246 292, 192 316, 162 330 Z"
          fill="#1e6b3a"
          opacity="0.68"
        />

        {/* Arching fern frond 1 (tall, sweeping up-right) */}
        <path
          d="M8 318 C48 236, 106 164, 198 118"
          stroke="url(#z-fern-bl)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g fill="#32a858" opacity="0.88">
          <path d="M44 256 C24 232, 26 208, 48 222 C54 236, 52 248, 44 256 Z" />
          <path d="M52 246 C78 238, 102 246, 88 264 C72 264, 58 258, 52 246 Z" />
          <path d="M74 216 C54 192, 58 170, 80 184 C84 198, 82 208, 74 216 Z" />
          <path d="M84 206 C110 198, 132 208, 118 224 C102 224, 90 218, 84 206 Z" />
          <path d="M108 178 C92 156, 98 136, 118 150 C120 162, 116 172, 108 178 Z" />
          <path d="M118 170 C142 162, 162 172, 148 186 C134 186, 124 180, 118 170 Z" />
          <path d="M144 148 C132 128, 138 112, 156 124 C156 134, 152 142, 144 148 Z" />
          <path d="M154 142 C176 136, 192 146, 180 158 C168 158, 160 152, 154 142 Z" />
          <path d="M178 128 C176 114, 188 106, 202 116 C196 124, 188 128, 178 128 Z" />
        </g>

        {/* Arching fern frond 2 (lower, wider) */}
        <path
          d="M42 320 C104 276, 182 246, 286 232"
          stroke="url(#z-fern-bl)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <g fill="#4cd471" opacity="0.72">
          <path d="M106 282 C98 258, 110 244, 126 260 C124 272, 116 280, 106 282 Z" />
          <path d="M122 276 C142 280, 158 294, 142 304 C130 298, 124 288, 122 276 Z" />
          <path d="M154 260 C148 238, 162 226, 176 242 C174 252, 164 258, 154 260 Z" />
          <path d="M172 256 C192 260, 206 274, 190 282 C178 276, 174 266, 172 256 Z" />
          <path d="M204 244 C202 224, 216 216, 228 230 C224 238, 214 244, 204 244 Z" />
          <path d="M222 242 C240 246, 252 258, 238 264 C228 260, 224 252, 222 242 Z" />
          <path d="M254 236 C258 222, 272 218, 284 230 C276 236, 266 238, 254 236 Z" />
        </g>

        {/* Mossy saproling tufts / glowing buds */}
        <circle cx="136" cy="222" r="3" fill="#7ee89b" opacity="0.6" />
        <circle cx="212" cy="196" r="2.2" fill="#52d1d6" opacity="0.55" />
        <circle cx="62" cy="176" r="2" fill="#7ee89b" opacity="0.5" />
      </svg>

      {/* Bottom-right vine-wrapped Zendikar hedron & jungle foliage */}
      <svg
        viewBox="0 0 380 320"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={HEDRON_BR_CLASS}
      >
        <defs>
          <linearGradient
            id="z-hedron-stone"
            x1="250"
            y1="80"
            x2="330"
            y2="250"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1c3024" />
            <stop offset="100%" stopColor="#0d1a12" />
          </linearGradient>
          <linearGradient
            id="z-fern-br"
            x1="380"
            y1="320"
            x2="110"
            y2="110"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0e361c" />
            <stop offset="60%" stopColor="#248544" />
            <stop offset="100%" stopColor="#5ee085" />
          </linearGradient>
        </defs>

        {/* Floating vine-wrapped Zendikar hedron */}
        <g opacity="0.88">
          <polygon
            points="286,78 338,166 286,254 234,166"
            fill="url(#z-hedron-stone)"
            stroke="#52d1d6"
            strokeOpacity="0.42"
            strokeWidth="1.5"
          />
          {/* Inner carved hedron facet & glowing runes */}
          <polygon
            points="286,98 322,166 286,234 250,166"
            fill="none"
            stroke="#52d1d6"
            strokeOpacity="0.32"
            strokeWidth="1.2"
          />
          <path
            d="M286 98 L286 234 M262 146 L286 166 L310 146 M262 186 L286 166 L310 186"
            stroke="#52d1d6"
            strokeOpacity="0.48"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          {/* Vine coiling around the hedron */}
          <path
            d="M242 204 C264 192, 306 184, 330 162 C314 140, 272 134, 256 122"
            stroke="#36b55a"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M268 188 C252 172, 260 156, 278 168 C280 178, 276 184, 268 188 Z"
            fill="#4cd471"
          />
          <path
            d="M306 174 C324 176, 334 190, 318 198 C308 194, 304 184, 306 174 Z"
            fill="#2ea855"
          />
          <path
            d="M274 134 C284 114, 302 114, 298 134 C290 138, 282 138, 274 134 Z"
            fill="#66e08a"
          />
        </g>

        {/* Broad jungle foliage rising from bottom-right */}
        <path
          d="M390 330 C354 238, 286 178, 178 158 C218 220, 262 276, 288 330 Z"
          fill="#134525"
          opacity="0.82"
        />
        <path
          d="M360 330 C292 272, 200 242, 92 252 C146 288, 202 314, 232 330 Z"
          fill="#1c6636"
          opacity="0.72"
        />

        {/* Arching fern frond sweeping left */}
        <path
          d="M364 318 C298 264, 222 224, 122 204"
          stroke="url(#z-fern-br)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <g fill="#38b861" opacity="0.84">
          <path d="M294 268 C304 244, 292 230, 276 246 C278 258, 284 266, 294 268 Z" />
          <path d="M278 260 C256 264, 240 278, 256 288 C268 282, 276 272, 278 260 Z" />
          <path d="M248 242 C254 220, 240 208, 226 224 C228 234, 238 240, 248 242 Z" />
          <path d="M230 236 C210 240, 196 254, 212 262 C224 256, 228 246, 230 236 Z" />
          <path d="M200 222 C202 202, 188 192, 176 208 C180 216, 190 222, 200 222 Z" />
          <path d="M182 218 C164 222, 152 234, 166 240 C176 236, 180 228, 182 218 Z" />
          <path d="M152 210 C148 196, 134 192, 122 204 C130 210, 140 212, 152 210 Z" />
        </g>

        <circle cx="242" cy="142" r="2.5" fill="#52d1d6" opacity="0.6" />
        <circle cx="196" cy="184" r="2.2" fill="#7ee89b" opacity="0.55" />
      </svg>
    </div>
  );
}
