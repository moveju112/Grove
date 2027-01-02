// 문법 규칙과 분석 순서는 Astryx(MIT, Meta Platforms)의 CodeBlock에서 가져왔다. 고지는 THIRD_PARTY_NOTICES.txt에 있다.

type Pattern = [type: TokenType, regex: RegExp];
type Grammar = { patterns: Pattern[]; plain: TokenType };
export const TOKEN_TYPES = ["keyword", "string", "comment", "number", "function", "type", "tag", "attribute", "property", "operator", "constant", "punctuation", "variable"] as const;
export type TokenType = typeof TOKEN_TYPES[number];
export type Token = { type: TokenType; start: number; end: number };

const keywords = (words: string): RegExp => new RegExp(`\\b(?:${words.trim().split(/\s+/).join("|")})\\b`);
const NUMBER = /\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*\.?[\d_]*(?:[eE][+-]?\d+)?)[a-zA-Z]*\b/;
const DOUBLE_QUOTED = /"(?:[^"\\\n]|\\.)*"/;
const SINGLE_QUOTED = /'(?:[^'\\\n]|\\.)*'/;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//;
const LINE_COMMENT = /\/\/[^\n]*/;
const CALL = /\b[a-zA-Z_$][\w$]*(?=\s*\()/;
const TYPE_NAME = /\b[A-Z][a-zA-Z0-9_]*\b/;
const OPERATOR = /[+\-*/%=!<>&|^~?:]+/;
const PUNCTUATION = /[{}()\[\];,.@]/;
const DIRECTIVE = /^[ \t]*#\s*\w+/m;
const C_WORDS = "auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL nullptr";
const CPP_WORDS = `${C_WORDS} alignas alignof catch class concept constexpr consteval co_await co_return co_yield decltype delete explicit export friend mutable namespace new noexcept operator override private protected public requires static_assert template this throw try typename using virtual final`;
const JS_KEYWORDS = /\b(const|let|var|function|class|if|else|for|while|return|import|export|from|default|async|await|try|catch|throw|new|typeof|instanceof|interface|type|enum|extends|implements|switch|case|break|continue|do|in|of|void|null|undefined|true|false|this|super|yield|delete|static|public|private|protected|readonly|abstract|as|is|keyof|declare|module|namespace|require)\b/;
const PYTHON_KEYWORDS = /\b(def|class|if|elif|else|for|while|return|import|from|as|with|try|except|raise|True|False|None|and|or|not|in|is|lambda|yield|async|await|pass|break|continue|del|global|nonlocal|assert|finally|print|self|cls)\b/;
const BASH_KEYWORDS = /\b(if|then|else|elif|fi|for|do|done|while|until|case|esac|function|in|select|return|exit|local|export|source|alias|unalias|readonly|shift|eval|exec|set|unset|trap|wait|read|echo|printf|test|true|false)\b/;
const CSS_KEYWORDS = /\b(important|inherit|initial|unset|revert|auto|none)\b/;
const PHP_KEYWORDS = /\b(function|class|if|else|elseif|for|foreach|while|return|echo|public|private|protected|static|new|try|catch|throw|namespace|use|require|require_once|include|include_once|extends|implements|interface|abstract|final|const|var|true|false|null|array|isset|unset|empty|list|match|enum|switch|case|break|continue|do|yield|fn)\b/;

function cLike(words: string, extra: Pattern[] = []): Pattern[] {
    return [
        ["comment", BLOCK_COMMENT], ["comment", LINE_COMMENT], ...extra, ["string", DOUBLE_QUOTED], ["string", SINGLE_QUOTED], ["number", NUMBER],
        ["keyword", keywords(words)], ["function", CALL], ["type", TYPE_NAME], ["operator", OPERATOR], ["punctuation", PUNCTUATION],
    ];
}

/** 이름을 빈칸으로 이어 둔 언어별 규칙. 앞선 규칙이 이긴다. */
const RULES: Record<string, () => Pattern[]> = {
    "typescript javascript tsx jsx ts js": () => [
        ["comment", /\/\*[\s\S]*?\*\//],
        ["comment", /\/\/[^\n]*/],
        ["string", /`(?:[^`\\]|\\.)*`/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'(?:[^'\\]|\\.)*'/],
        ["constant", /@[\w]+/],
        ["number", /\b0[xX][0-9a-fA-F_]+\b/],
        ["number", /\b0[bB][01_]+\b/],
        ["number", /\b0[oO][0-7_]+\b/],
        ["number", /\b\d[\d_]*\.?[\d_]*(?:[eE][+-]?\d+)?\b/],
        ["keyword", JS_KEYWORDS],
        ["function", /\b[a-zA-Z_$][\w$]*(?=\s*\()/],
        ["type", /\b[A-Z][a-zA-Z0-9_]*\b/],
        ["operator", /[+\-*/%=!<>&|^~?:]+/],
        ["punctuation", /[{}()\[\];,.]/],
        ["variable", /\b[a-zA-Z_$][\w$]*\b/],
    ],
    "json": () => [
        ["property", /"(?:[^"\\]|\\.)*"(?=\s*:)/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["number", /-?\b\d+\.?\d*(?:[eE][+-]?\d+)?\b/],
        ["constant", /\b(true|false|null)\b/],
        ["punctuation", /[{}()\[\]:,]/],
    ],
    "html xml svg": () => [
        ["comment", /<!--[\s\S]*?-->/],
        ["keyword", /<!DOCTYPE[^>]*>/i],
        ["tag", /<\/[a-zA-Z][\w-]*\s*>/],
        ["tag", /<[a-zA-Z][\w-]*/],
        ["tag", /\/?>/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'(?:[^'\\]|\\.)*'/],
        ["attribute", /\b[a-zA-Z_:][\w:.-]*(?=\s*=)/],
        ["operator", /=/],
    ],
    "css scss less": () => [
        ["comment", /\/\*[\s\S]*?\*\//],
        ["comment", /\/\/[^\n]*/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'(?:[^'\\]|\\.)*'/],
        ["variable", /--[a-zA-Z_-][\w-]*/],
        ["number", /-?\b\d+\.?\d*(?:px|em|rem|%|vh|vw|vmin|vmax|ch|ex|deg|rad|turn|s|ms|fr)?\b/],
        ["constant", /#[0-9a-fA-F]{3,8}\b/],
        ["keyword", CSS_KEYWORDS],
        ["keyword", /@[a-zA-Z][\w-]*/],
        ["tag", /[.#][a-zA-Z_-][\w-]*/],
        ["keyword", /::?[a-zA-Z][\w-]*/],
        ["function", /\b[a-zA-Z_-][\w-]*(?=\s*\()/],
        ["property", /[a-zA-Z_-][\w-]*(?=\s*:)/],
        ["punctuation", /[{}()\[\];:,]/],
        ["operator", /[+~>*=|^$]/],
    ],
    "python py": () => [
        ["string", /"""[\s\S]*?"""/],
        ["string", /'''[\s\S]*?'''/],
        ["string", /f"(?:[^"\\]|\\.)*"/],
        ["string", /f'(?:[^'\\]|\\.)*'/],
        ["comment", /#[^\n]*/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'(?:[^'\\]|\\.)*'/],
        ["constant", /@[\w.]+/],
        ["number", /\b0[xX][0-9a-fA-F_]+\b/],
        ["number", /\b0[bB][01_]+\b/],
        ["number", /\b0[oO][0-7_]+\b/],
        ["number", /\b\d[\d_]*\.?[\d_]*(?:[eE][+-]?\d+)?j?\b/],
        ["keyword", PYTHON_KEYWORDS],
        ["function", /\b[a-zA-Z_][\w]*(?=\s*\()/],
        ["type", /\b[A-Z][a-zA-Z0-9_]*\b/],
        ["operator", /[+\-*/%=!<>&|^~@:]+/],
        ["punctuation", /[{}()\[\];,.]/],
        ["variable", /\b[a-zA-Z_][\w]*\b/],
    ],
    "bash sh zsh shell": () => [
        ["comment", /#[^\n]*/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'[^']*'/],
        ["variable", /\$\{[^}]+\}/],
        ["variable", /\$[a-zA-Z_][\w]*/],
        ["variable", /\$[0-9@#?*!$-]/],
        ["number", /\b\d+\b/],
        ["keyword", BASH_KEYWORDS],
        ["function", /\b[a-zA-Z_][\w]*(?=\s*\()/],
        ["operator", /[|&<>;!]+/],
        ["punctuation", /[{}()\[\]]/],
    ],
    "php": () => [
        ["comment", /\/\*[\s\S]*?\*\//],
        ["comment", /\/\/[^\n]*/],
        ["comment", /#[^\n]*/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'(?:[^'\\]|\\.)*'/],
        ["variable", /\$[a-zA-Z_][\w]*/],
        ["number", /\b0[xX][0-9a-fA-F]+\b/],
        ["number", /\b\d+\.?\d*(?:[eE][+-]?\d+)?\b/],
        ["keyword", PHP_KEYWORDS],
        ["function", /\b[a-zA-Z_][\w]*(?=\s*\()/],
        ["type", /\b[A-Z][a-zA-Z0-9_]*\b/],
        ["operator", /[+\-*/%=!<>&|^~?:.]+/],
        ["constant", /@[\w]+/],
        ["punctuation", /[{}()\[\];,.]/],
    ],
    "yaml yml": () => [
        ["comment", /#[^\n]*/],
        ["string", /"(?:[^"\\]|\\.)*"/],
        ["string", /'(?:[^'\\]|\\.)*'/],
        ["constant", /\b(true|false|yes|no|on|off|null|~)\b/i],
        ["variable", /[&*][\w]+/],
        ["type", /!!\w+/],
        ["number", /\b-?\d+\.?\d*(?:[eE][+-]?\d+)?\b/],
        ["property", /^[ \t]*[\w][\w ./-]*(?=\s*:)/m],
        ["keyword", /---/],
        ["keyword", /\.\.\./],
        ["operator", /[:|>\-?]/],
        ["punctuation", /[{}()\[\],]/],
        ["variable", /\b[a-zA-Z_][\w]*\b/],
    ],
    "markdown md": () => [
        ["keyword", /^```[\w]*$/m],
        ["keyword", /^#{1,6}\s+.*/m],
        ["keyword", /^---$/m],
        ["keyword", /^\*\*\*$/m],
        ["string", /\*\*(?:[^*]|\*(?!\*))+\*\*/],
        ["string", /\*(?:[^*])+\*/],
        ["constant", /`[^`]+`/],
        ["function", /\[(?:[^\]])+\]\([^)]+\)/],
        ["comment", /^>\s+.*/m],
        ["operator", /^\s*[-*+]\s/m],
        ["number", /^\s*\d+\.\s/m],
    ],
    "c h": () => cLike(C_WORDS, [["keyword", DIRECTIVE]]),
    "cpp c++ cc cxx hpp hh": () => cLike(CPP_WORDS, [
        ["keyword", DIRECTIVE],
        ["string", /\b(?:u8|[uUL])?R"([^()\\\s]{0,16})\([\s\S]*?\)\1"/],
    ]),
    "sql": () => [
        ["comment", /--[^\n]*/],
        ["comment", BLOCK_COMMENT],
        ["string", /'(?:[^']|'')*'/],
        ["property", /"[^"\n]*"|`[^`\n]*`/],
        ["number", NUMBER],
        ["keyword", /\b(?:select|from|where|and|or|not|in|is|null|as|join|inner|left|right|full|outer|cross|on|group|by|order|having|limit|offset|union|all|distinct|insert|into|values|update|set|delete|create|table|view|index|drop|alter|add|primary|key|foreign|references|with|case|when|then|else|end|exists|between|like|asc|desc|true|false|default|returning|interval)\b/i],
        ["function", CALL],
        ["operator", /[+\-*/%=<>!|]+/],
        ["punctuation", PUNCTUATION],
    ],
    "rust rs": () => cLike("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while", [
        ["constant", /#!?\[[^\]\n]*\]/],
        ["function", /\b[a-zA-Z_]\w*!(?=\s*[([{])/],
        ["string", /\bb?r(#*)"[\s\S]*?"\1/],
        ["type", /'[a-z_]\w*\b(?!')/],
    ]),
    "kotlin kt kts": () => cLike("as break class continue do else false for fun if in interface is null object package return super this throw true try typealias val var when while by constructor init companion data sealed enum open override private protected public internal suspend inline lateinit import", [
        ["constant", /@\w+/],
        ["string", /"""[\s\S]*?"""/],
    ]),
    "swift": () => cLike("associatedtype class deinit enum extension func import init inout internal let open operator private protocol public static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch false is nil rethrows super self Self throw throws true try async await actor some any", [
        ["string", /(#+)"[\s\S]*?"\1/],
        ["constant", /[@#]\w+/],
        ["string", /"""[\s\S]*?"""/],
    ]),
    "go golang": () => cLike("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota", [["string", /`[^`]*`/]]),
};

const compiled = new Map<string, Grammar | null>();
function grammarOf(language: string): Grammar | null {
    const known = compiled.get(language);
    if (known !== undefined) return known;
    const entry = Object.entries(RULES).find(([names]) => names.split(" ").includes(language));
    const grammar: Grammar | null = entry ? {
        plain: language === "json" ? "punctuation" : "variable",
        patterns: entry[1]().map(([type, regex]) => [type, new RegExp(regex.source, `${regex.flags}y`)]),
    } : null;
    compiled.set(language, grammar);
    return grammar;
}

function tokenizeLine(code: string, { patterns, plain }: Grammar, from: number, to: number): Token[] {
    const tokens: Token[] = [];
    let at = from;
    scan: while (at < to) {
        for (const [type, regex] of patterns) {
            regex.lastIndex = at;
            const length = regex.exec(code)?.[0].length;
            if (!length) continue;
            if (type !== plain) tokens.push({ type, start: at - from, end: at - from + length });
            at += length;
            continue scan;
        }
        at++;
    }
    return tokens;
}

/** 줄마다 색칠할 조각을 차례로 낸다. 모르는 언어는 아무것도 내지 않는다. */
export function* tokenizeLines(code: string, language: string): Generator<Token[]> {
    const grammar = grammarOf(language);
    if (!grammar) return;
    for (let from = 0; from <= code.length;) {
        const end = code.indexOf("\n", from), to = end < 0 ? code.length : end;
        yield tokenizeLine(code, grammar, from, to);
        from = to + 1;
    }
}
