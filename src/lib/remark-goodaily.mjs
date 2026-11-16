/**
 * 굿데일리 본문 커스텀 블록 — remark-directive 위에서 동작합니다.
 *
 * 글 안에서 쓸 수 있는 문법:
 *   :::callout{type="info"}     ← 강조 박스 (info / tip / warn / point)
 *   여기에 본문. **굵게**, [링크](/) 등 마크다운 그대로 사용 가능.
 *   :::
 *
 *   :hl[형광펜으로 강조할 문구]                 ← 인라인 형광펜
 *
 *   :button[문의하기]{href="/contact"}         ← 버튼형 링크
 *
 * 렌더링 결과의 색·모양은 src/styles/global.css 의 `.prose .callout` 등에서 제어합니다.
 */

const CALLOUT_TYPES = new Set(['info', 'tip', 'warn', 'point']);
const TEXT_DIRECTIVES = new Set(['hl', 'button']);

const toText = (node) => (node.type === 'text' ? node.value : (node.children || []).map(toText).join(''));

export default function remarkGoodaily() {
  return (tree) => walk(tree);
}

function walk(node) {
  if (!node || !Array.isArray(node.children)) return;
  node.children.forEach((child, i) => {
    // 표는 .table-wrap으로 감싸 모바일에서 가로 스크롤되게 함 (스타일: global.css)
    if (child.type === 'table') {
      node.children[i] = {
        type: 'goodailyTableWrap',
        data: { hName: 'div', hProperties: { className: ['table-wrap'] } },
        children: [child],
      };
      walk(child);
      return;
    }
    // 정의되지 않은 인라인 지시어(예: "09:00"의 ":00")는 원래 글자로 되돌림
    if (child.type === 'textDirective' && !TEXT_DIRECTIVES.has(child.name)) {
      const label = child.children && child.children.length ? `[${toText(child)}]` : '';
      node.children[i] = { type: 'text', value: `:${child.name}${label}` };
      return;
    }
    transform(child);
    walk(child);
  });
}

function transform(node) {
  // 본문 이미지는 화면에 가까워질 때 불러온다
  if (node.type === 'image') {
    node.data = node.data || {};
    node.data.hProperties = { ...(node.data.hProperties || {}), loading: 'lazy', decoding: 'async' };
    return;
  }

  // 강조 박스 (블록)
  if (node.type === 'containerDirective' && node.name === 'callout') {
    const raw = node.attributes && node.attributes.type;
    const type = CALLOUT_TYPES.has(raw) ? raw : 'info';
    node.data = node.data || {};
    node.data.hName = 'aside';
    node.data.hProperties = {
      className: ['callout', `callout--${type}`],
      'data-callout': type,
    };
    return;
  }

  // 형광펜 (인라인)
  if (node.type === 'textDirective' && node.name === 'hl') {
    node.data = node.data || {};
    node.data.hName = 'mark';
    node.data.hProperties = { className: ['post-hl'] };
    return;
  }

  // 버튼형 링크 (인라인/블록 모두 허용)
  if ((node.type === 'textDirective' || node.type === 'leafDirective') && node.name === 'button') {
    const href = (node.attributes && node.attributes.href) || '#';
    node.data = node.data || {};
    node.data.hName = 'a';
    node.data.hProperties = { className: ['post-button'], href };
    return;
  }
}
