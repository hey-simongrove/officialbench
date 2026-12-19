import Link from "next/link";
import { getDictionary, localizeHref, type Locale } from "@/i18n";

const guide = {
  "zh-cn": [
    [
      "什么是 AI 中转站？",
      "AI 中转站通过统一接口把请求转发给模型服务。选站时先确定要用的模型，再对照官方 API 比较价格、可用率和功能支持。",
    ],
    [
      "首字延迟低，回答就一定快吗？",
      "首字延迟（TTFT）衡量发出请求到收到第一个 token 的时间。长回答还要看后续生成速度。比较同一模型的 P50 和 P95，可以看出通常要等多久，以及慢的时候会等多久。",
    ],
    [
      "保真度高就能证明是官方模型吗？",
      "保真度衡量测试场景中输出与协议行为和官方直连有多接近。高分不能证明上游身份，未测也不等于不支持。",
    ],
  ],
  "zh-tw": [
    [
      "什麼是 AI 中轉站？",
      "AI 中轉站透過統一介面將請求轉送給模型服務。先選定模型，再對照官方 API 比較價格、可用率與支援的功能。",
    ],
    [
      "首字延遲低，回答就一定快嗎？",
      "首字延遲（TTFT）是送出請求到收到第一個 token 的時間。長回答還要看後續生成速度。比較同一模型的 P50 與 P95，就能了解平時與較慢時的等待時間。",
    ],
    [
      "保真度高就能證明是官方模型嗎？",
      "保真度衡量測試情境中的輸出與協定行為和官方 API 有多接近。高分無法證明上游身分，未測也不代表不支援。",
    ],
  ],
  en: [
    [
      "What is an AI API relay?",
      "A relay forwards requests to model providers through a common API. Choose a model first, then compare each relay’s prices, uptime and features with the official API.",
    ],
    [
      "Does a low time to first token mean faster answers?",
      "Time to first token (TTFT) measures how long it takes for a response to start. Long answers also depend on generation speed. Compare P50 and P95 for the same model to see typical waits and slower requests.",
    ],
    [
      "Can a high fidelity score prove which model served a request?",
      "Fidelity measures how closely outputs and protocol behavior match the official API in the scenarios tested. It cannot verify the upstream model’s identity. An untested feature may still be supported.",
    ],
  ],
  es: [
    [
      "¿Qué es un relay de API de IA?",
      "Un relay reenvía solicitudes a proveedores de modelos mediante una interfaz común. Elige un modelo y compara los precios, la disponibilidad y las funciones de cada relay con la API oficial.",
    ],
    [
      "¿Un primer token rápido garantiza una respuesta rápida?",
      "El tiempo hasta el primer token (TTFT) mide cuánto tarda en empezar la respuesta. En textos largos también importa la velocidad de generación. Compara P50 y P95 del mismo modelo para ver las esperas habituales y las más largas.",
    ],
    [
      "¿La fidelidad confirma la identidad del modelo?",
      "La puntuación refleja cuánto se parecen las respuestas y el comportamiento del protocolo a los de la API oficial en las pruebas. No identifica al modelo de origen. Una función sin medir podría estar disponible.",
    ],
  ],
  ja: [
    [
      "AI中継APIとは？",
      "複数のモデル提供元に共通のインターフェースでリクエストを転送するサービスです。利用するモデルを決めてから、料金、稼働率、対応機能を公式APIと比較できます。",
    ],
    [
      "最初のトークンが早ければ、回答も早く終わりますか？",
      "TTFTはリクエストを送ってから最初のトークンを受け取るまでの時間です。長文では生成速度も影響します。同じモデルのP50とP95を比べると、通常の待ち時間と遅い場合の差が分かります。",
    ],
    [
      "忠実度が高ければ公式モデルだと確認できますか？",
      "忠実度はテストした条件で出力やプロトコルの挙動が公式APIにどれだけ近いかを示します。提供元やモデルの同一性は証明できません。未測定の機能でも利用できる場合があります。",
    ],
  ],
};

export function BenchmarkGuide({ locale }: { locale: Locale }) {
  const dict = getDictionary(locale);
  const entries = guide[locale];
  const links = [
    ["/providers", dict.nav.allStations],
    ["/rankings/ttft", dict.nav.rankTtft],
    ["/methodology", dict.nav.methodologyLink],
  ];
  return (
    <div className="mx-auto max-w-[1440px] px-5 sm:px-8">
      <div className="grid gap-6 border-t pt-8 lg:grid-cols-3 lg:gap-10">
        {links.map(([path, title], i) => (
          <section key={path} className="space-y-2">
            <h2 className="text-base font-semibold">{entries[i][0]}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{entries[i][1]}</p>
            <Link className="text-sm text-indigo-700 hover:underline dark:text-indigo-300" href={localizeHref(path, locale)}>
              {title} →
            </Link>
          </section>
        ))}
      </div>
    </div>
  );
}
