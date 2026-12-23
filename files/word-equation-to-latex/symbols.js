/*
 * Signs and names of LaTeX for the characters Word keeps in an equation, used by read-equation.js.
 * Everything here compiles with amsmath and amssymb, apart from the three integrals in ESINT, which need esint.
 */
(() => {
  'use strict';

  // "≤ \leq  ≥ \geq": a character and its LaTeX, pairs divided by two spaces.
  const table = text => new Map(text.trim().split(/\s{2,}|\n\s*/).map(pair => { const [, sign, tex] = /^(\S+) (.*)$/.exec(pair); return [sign, tex]; }));

  const RELATIONS = table(String.raw`
    = =  < <  > >  : :  ∶ :  ∷ ::  ≤ \leq  ≥ \geq  ≠ \neq  ≈ \approx  ≡ \equiv  ≅ \cong  ∼ \sim  ~ \sim  ≃ \simeq  ∝ \propto  ≪ \ll  ≫ \gg
    ≺ \prec  ≻ \succ  ≼ \preccurlyeq  ≽ \succcurlyeq  ⪯ \preceq  ⪰ \succeq  ⊥ \perp  ⟂ \perp  ∥ \parallel  ∦ \nparallel  ∣ \mid  ∤ \nmid
    ∈ \in  ∉ \notin  ∋ \ni  ∌ \not\ni  ⊂ \subset  ⊃ \supset  ⊆ \subseteq  ⊇ \supseteq  ⊊ \subsetneq  ⊋ \supsetneq  ⊄ \not\subset  ⊅ \not\supset
    ⊈ \nsubseteq  ⊉ \nsupseteq  ⊏ \sqsubset  ⊐ \sqsupset  ⊑ \sqsubseteq  ⊒ \sqsupseteq  ⋐ \Subset  ⋑ \Supset  ⫅ \subseteqq  ⫆ \supseteqq
    ≍ \asymp  ≐ \doteq  ≑ \doteqdot  ≒ \fallingdotseq  ≓ \risingdotseq  ≔ \mathrel{:=}  ≕ \mathrel{=:}  ≖ \eqcirc  ≗ \circeq  ≜ \triangleq
    ≝ \overset{\mathrm{def}}{=}  ≟ \overset{?}{=}  ≙ \overset{\wedge}{=}  ≊ \approxeq  ≲ \lesssim  ≳ \gtrsim  ≶ \lessgtr  ≷ \gtrless
    ⋚ \lesseqgtr  ⋛ \gtreqless  ⩽ \leqslant  ⩾ \geqslant  ≦ \leqq  ≧ \geqq  ≨ \lneqq  ≩ \gneqq  ⪇ \lneq  ⪈ \gneq  ⪅ \lessapprox  ⪆ \gtrapprox
    ≾ \precsim  ≿ \succsim  ⪷ \precapprox  ⪸ \succapprox  ⋞ \curlyeqprec  ⋟ \curlyeqsucc  ⋘ \lll  ⋙ \ggg
    ≮ \nless  ≯ \ngtr  ≰ \nleq  ≱ \ngeq  ⊀ \nprec  ⊁ \nsucc  ≁ \nsim  ≇ \ncong  ≢ \not\equiv  ≉ \not\approx  ≄ \not\simeq
    ∽ \backsim  ⋍ \backsimeq  ≏ \bumpeq  ≎ \Bumpeq  ≬ \between  ⋔ \pitchfork  ⊢ \vdash  ⊣ \dashv  ⊨ \models  ⊩ \Vdash  ⊪ \Vvdash
    ⊬ \nvdash  ⊭ \nvDash  ⊮ \nVdash  ⊯ \nVDash  ⋈ \bowtie  ⌢ \frown  ⌣ \smile  ⊲ \vartriangleleft  ⊳ \vartriangleright
    ⊴ \trianglelefteq  ⊵ \trianglerighteq  ⋪ \ntriangleleft  ⋫ \ntriangleright  ⋬ \ntrianglelefteq  ⋭ \ntrianglerighteq
    ∴ \therefore  ∵ \because  ϶ \backepsilon  ⊸ \multimap
    → \to  ← \leftarrow  ↔ \leftrightarrow  ⇒ \Rightarrow  ⇐ \Leftarrow  ⇔ \Leftrightarrow  ⟶ \longrightarrow  ⟵ \longleftarrow
    ⟷ \longleftrightarrow  ⟹ \Longrightarrow  ⟸ \Longleftarrow  ⟺ \Longleftrightarrow  ↦ \mapsto  ⟼ \longmapsto  ↑ \uparrow  ↓ \downarrow
    ↕ \updownarrow  ⇑ \Uparrow  ⇓ \Downarrow  ⇕ \Updownarrow  ↗ \nearrow  ↘ \searrow  ↙ \swarrow  ↖ \nwarrow  ↪ \hookrightarrow  ↩ \hookleftarrow
    ⇀ \rightharpoonup  ⇁ \rightharpoondown  ↼ \leftharpoonup  ↽ \leftharpoondown  ⇌ \rightleftharpoons  ⇋ \leftrightharpoons
    ⇄ \rightleftarrows  ⇆ \leftrightarrows  ⇉ \rightrightarrows  ⇇ \leftleftarrows  ⇈ \upuparrows  ⇊ \downdownarrows
    ↠ \twoheadrightarrow  ↞ \twoheadleftarrow  ↣ \rightarrowtail  ↢ \leftarrowtail  ⇝ \rightsquigarrow  ↝ \rightsquigarrow  ↭ \leftrightsquigarrow
    ↛ \nrightarrow  ↚ \nleftarrow  ↮ \nleftrightarrow  ⇏ \nRightarrow  ⇍ \nLeftarrow  ⇎ \nLeftrightarrow  ↺ \circlearrowleft  ↻ \circlearrowright
    ↶ \curvearrowleft  ↷ \curvearrowright  ↿ \upharpoonleft  ↾ \upharpoonright  ⇃ \downharpoonleft  ⇂ \downharpoonright  ⇛ \Rrightarrow
    ⇚ \Lleftarrow  ↰ \Lsh  ↱ \Rsh  ↫ \looparrowleft  ↬ \looparrowright  ⇢ \dashrightarrow  ⇠ \dashleftarrow`);

  const BINARY = table(String.raw`
    + +  - -  − -  – -  ± \pm  ∓ \mp  × \times  ÷ \div  ⋅ \cdot  · \cdot  ∙ \bullet  • \bullet  * *  ∗ *  ∘ \circ  ⊕ \oplus  ⊖ \ominus  ⊗ \otimes
    ⊘ \oslash  ⊙ \odot  ∩ \cap  ∪ \cup  ⊎ \uplus  ⊓ \sqcap  ⊔ \sqcup  ∧ \wedge  ∨ \vee  ⊻ \veebar  ⊼ \barwedge  ∖ \setminus  ⋆ \star  ≀ \wr
    ⋄ \diamond  ⊞ \boxplus  ⊟ \boxminus  ⊠ \boxtimes  ⊡ \boxdot  ⊛ \circledast  ⊚ \circledcirc  ⊝ \circleddash  ⋉ \ltimes  ⋊ \rtimes
    ⋋ \leftthreetimes  ⋌ \rightthreetimes  ⋎ \curlyvee  ⋏ \curlywedge  ∔ \dotplus  ⊺ \intercal  ⋒ \Cap  ⋓ \Cup  † \dagger  ‡ \ddagger
    ⨿ \amalg  ⋇ \divideontimes`);

  const LETTERS = table(String.raw`
    α \alpha  β \beta  γ \gamma  δ \delta  ε \varepsilon  ϵ \epsilon  ζ \zeta  η \eta  θ \theta  ϑ \vartheta  ι \iota  κ \kappa  ϰ \varkappa
    λ \lambda  μ \mu  µ \mu  ν \nu  ξ \xi  ο o  π \pi  ϖ \varpi  ρ \rho  ϱ \varrho  σ \sigma  ς \varsigma  τ \tau  υ \upsilon  φ \varphi
    ϕ \phi  χ \chi  ψ \psi  ω \omega  ϝ \digamma
    Γ \Gamma  Δ \Delta  ∆ \Delta  Θ \Theta  ϴ \Theta  Λ \Lambda  Ξ \Xi  Π \Pi  Σ \Sigma  Υ \Upsilon  ϒ \Upsilon  Φ \Phi  Ψ \Psi  Ω \Omega  Ω \Omega
    Α \mathrm{A}  Β \mathrm{B}  Ε \mathrm{E}  Ζ \mathrm{Z}  Η \mathrm{H}  Ι \mathrm{I}  Κ \mathrm{K}  Μ \mathrm{M}  Ν \mathrm{N}  Ο \mathrm{O}
    Ρ \mathrm{P}  Τ \mathrm{T}  Χ \mathrm{X}`);

  const SIGNS = table(String.raw`
    ∞ \infty  ∂ \partial  ∇ \nabla  ∀ \forall  ∃ \exists  ∄ \nexists  ¬ \neg  ∅ \emptyset  ⌀ \varnothing  ℵ \aleph  ℶ \beth  ℷ \gimel  ℸ \daleth  ℏ \hbar  ħ \hbar
    ℓ \ell  ℘ \wp  ∠ \angle  ∡ \measuredangle  ∢ \sphericalangle  ⊤ \top  ‵ \backprime  … \ldots  ⋯ \cdots  ⋮ \vdots  ⋱ \ddots
    ⋰ \cdot^{\cdot^{\cdot}}  □ \square  ■ \blacksquare  ∎ \blacksquare  ▫ \square  ☐ \square  ☑ \checkmark  ☒ \boxtimes  ✔ \checkmark  ✗ \times  ✘ \times  ● \bullet  ▪ \blacksquare  ○ \circ  ► \blacktriangleright  ▶ \blacktriangleright  ▷ \triangleright  △ \triangle  ▲ \blacktriangle  ▽ \triangledown  ▼ \blacktriangledown  ◊ \lozenge
    ⧫ \blacklozenge  ★ \bigstar  ♣ \clubsuit  ♦ \diamondsuit  ♢ \diamondsuit  ♥ \heartsuit  ♡ \heartsuit  ♠ \spadesuit  ♭ \flat  ♮ \natural  ♯ \sharp
    ∁ \complement  ð \eth  ı \imath  ȷ \jmath  𝚤 \imath  𝚥 \jmath  Ⅎ \Finv  ⅁ \Game  ℧ \mho  £ \pounds  ¥ \yen  ✓ \checkmark  ✠ \maltese  ◯ \bigcirc  Ⓢ \circledS  ® \circledR
    # \#  % \%  $ \$  & \&  _ \_  \ \backslash  ? ?  ! !  / /  . .  @ @
    ½ \tfrac{1}{2}  ⅓ \tfrac{1}{3}  ⅔ \tfrac{2}{3}  ¼ \tfrac{1}{4}  ¾ \tfrac{3}{4}  ⅕ \tfrac{1}{5}  ⅛ \tfrac{1}{8}`);

  const OPERATORS = table(String.raw`
    ∑ \sum  ∏ \prod  ∐ \coprod  ∫ \int  ∬ \iint  ∭ \iiint  ⨌ \iiiint  ∮ \oint  ∯ \oiint  ∲ \varointclockwise  ∳ \ointctrclockwise
    ⋀ \bigwedge  ⋁ \bigvee  ⋂ \bigcap  ⋃ \bigcup  ⨀ \bigodot  ⨁ \bigoplus  ⨂ \bigotimes  ⨄ \biguplus  ⨆ \bigsqcup`);
  const ESINT = /\\(?:oiint|varointclockwise|ointctrclockwise)(?![a-zA-Z])/;

  // Brackets as \left and \right take them.
  const OPENING = table(String.raw`( (  [ [  { \{  ⟨ \langle  〈 \langle  〈 \langle  ⌊ \lfloor  ⌈ \lceil  ⌜ \ulcorner  ⌞ \llcorner  ⟮ \lgroup  ⎰ \lmoustache`);
  const CLOSING = table(String.raw`) )  ] ]  } \}  ⟩ \rangle  〉 \rangle  〉 \rangle  ⌋ \rfloor  ⌉ \rceil  ⌝ \urcorner  ⌟ \lrcorner  ⟯ \rgroup  ⎱ \rmoustache`);
  const FENCES = new Map([...OPENING, ...CLOSING, ...table(String.raw`| |  ∣ |  │ |  ǀ |  ‖ \|  ∥ \|  / /  \ \backslash  < \langle  > \rangle  ↑ \uparrow  ↓ \downarrow  ↕ \updownarrow`)]);

  // The accents of m:acc: over one letter, and over more.
  const ACCENTS = new Map(Object.entries({
    '\u0302': ['\\hat', '\\widehat'], '\u0303': ['\\tilde', '\\widetilde'], '\u0304': ['\\bar', '\\overline'], '\u0305': ['\\bar', '\\overline'],
    '\u0307': ['\\dot'], '\u0308': ['\\ddot'], '\u20db': ['\\dddot'], '\u20dc': ['\\ddddot'], '\u030c': ['\\check'], '\u0301': ['\\acute'],
    '\u0300': ['\\grave'], '\u0306': ['\\breve'], '\u030a': ['\\mathring'], '\u20d7': ['\\vec', '\\overrightarrow'], '\u20d6': ['\\overleftarrow'],
    '\u20e1': ['\\overleftrightarrow'], '\u0332': ['\\underline'], '\u0331': ['\\underline'],
  }));
  // The same marks as characters of their own, as other programs write them.
  const LOOSE_ACCENTS = { '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '¯': '\u0305', '‾': '\u0305', '_': '\u0332', '˙': '\u0307', '¨': '\u0308', 'ˇ': '\u030c', '´': '\u0301', '`': '\u0300', '˘': '\u0306', '˚': '\u030a', '→': '\u20d7', '⃑': '\u20d7', '←': '\u20d6', '⃐': '\u20d6', '↔': '\u20e1' };

  // Function names LaTeX has, and those of them that take a limit below.
  const FUNCTIONS = new Set('arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min Pr sec sin sinh sup tan tanh'.split(' '));
  const WITH_LIMITS = new Set('det gcd inf lim liminf limsup max min Pr sup'.split(' '));

  // Superscript and subscript characters, as in m² and H₂O.
  const RAISED = {}, LOWERED = {};
  [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ'].forEach((c, i) => { RAISED[c] = '0123456789+-=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW'[i]; });
  [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'].forEach((c, i) => { LOWERED[c] = '0123456789+-=()aehijklmnoprstuvx'[i]; });

  // Letters of the mathematical alphabets (𝐱, 𝒜, ℝ …) as a plain letter with its style: { letter, scr, sty }, or null.
  const ALPHABETS = [['', 'b'], ['', ''], ['', 'bi'], ['script', ''], ['script', 'b'], ['fraktur', ''], ['double-struck', ''], ['fraktur', 'b'], ['sans-serif', 'p'], ['sans-serif', 'b'],
    ['sans-serif', 'i'], ['sans-serif', 'bi'], ['monospace', 'p']];
  const LETTERLIKE = { ℂ: 'double-struck', ℍ: 'double-struck', ℕ: 'double-struck', ℙ: 'double-struck', ℚ: 'double-struck', ℝ: 'double-struck', ℤ: 'double-struck', ℽ: 'double-struck',
    ℬ: 'script', ℰ: 'script', ℱ: 'script', ℋ: 'script', ℐ: 'script', ℒ: 'script', ℳ: 'script', ℛ: 'script', ℊ: 'script', ℯ: 'script', ℴ: 'script',
    ℭ: 'fraktur', ℌ: 'fraktur', ℑ: 'fraktur', ℜ: 'fraktur', ℨ: 'fraktur', ℎ: '' };
  function alphabet(sign) {
    if (sign in LETTERLIKE) return { letter: sign.normalize('NFKD'), scr: LETTERLIKE[sign], sty: '' };
    const code = sign.codePointAt(0);
    if (code < 0x1d400 || code > 0x1d7ff || code === 0x1d6a4 || code === 0x1d6a5) return null;
    const letter = sign.normalize('NFKD');
    if (code < 0x1d6a4) { const [scr, sty] = ALPHABETS[Math.floor((code - 0x1d400) / 52)]; return { letter, scr, sty }; }
    if (code < 0x1d7ce) return { letter, scr: '', sty: ['b', '', 'bi', 'b', 'bi'][Math.floor((code - 0x1d6a8) / 58)] };
    return { letter, scr: ['', 'double-struck', 'sans-serif', 'sans-serif', 'monospace'][Math.floor((code - 0x1d7ce) / 10)], sty: ['b', '', '', 'b', ''][Math.floor((code - 0x1d7ce) / 10)] };
  }

  window.WordSigns = { RELATIONS, BINARY, LETTERS, SIGNS, OPERATORS, ESINT, OPENING, CLOSING, FENCES, ACCENTS, LOOSE_ACCENTS, FUNCTIONS, WITH_LIMITS, RAISED, LOWERED, alphabet };
})();
