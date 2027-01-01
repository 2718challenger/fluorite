# Fluorite 문법 정리

Fluorite 에서 쓸 수 있는 마크다운 문법을 모았습니다. 각 항목은 **쓰는 법**(회색 상자)과 **결과**를 함께 보여 줍니다.
이 파일을 Fluorite 로 열면 결과가 그대로 그려집니다.

> [!info] 목차
> 1. 기본 문법 (CommonMark)
> 2. 코드
> 3. 수식 (LaTeX) · LaTeX Suite
> 4. 표 · 각주
> 5. Obsidian 문법 (형광펜 · 링크 · 콜아웃 · 태그 · 주석)
> 6. Fluorite 만의 문법
> 7. HTML · 특수 문자
> 8. 단축키 요약

---

## 1. 기본 문법

### 제목

```md
# 제목 1
## 제목 2
### 제목 3
#### 제목 4
```

`#` 뒤에는 **반드시 한 칸** 띄웁니다. `#제목` 처럼 붙이면 제목이 아니라 태그가 됩니다.

### 글자 꾸미기

| 쓰는 법 | 결과 |
|---|---|
| `**굵게**` 또는 `__굵게__` | **굵게** |
| `*기울임*` 또는 `_기울임_` | *기울임* |
| `***굵은 기울임***` | ***굵은 기울임*** |
| `~~취소선~~` | ~~취소선~~ |
| `` `인라인 코드` `` | `인라인 코드` |

### 문단과 줄바꿈

```md
첫째 줄
같은 문단으로 이어집니다.

빈 줄을 두면 새 문단입니다.
줄 끝에 \
역슬래시를 쓰면 강제 줄바꿈입니다.
```

첫째 줄
같은 문단으로 이어집니다.

빈 줄을 두면 새 문단입니다.
줄 끝에 \
역슬래시를 쓰면 강제 줄바꿈입니다.

### 목록

```md
- 사과
- 배
  - 들여 쓰면 하위 항목
    - 더 깊게

1. 첫째
2. 둘째
3. 셋째

- [ ] 할 일
- [x] 끝난 일
```

- 사과
- 배
  - 들여 쓰면 하위 항목
    - 더 깊게

1. 첫째
2. 둘째
3. 셋째

- [ ] 할 일
- [x] 끝난 일

> 할 일은 `Ctrl+Enter` 로 체크를 바꾸고, 읽기 보기에서는 눌러서 바꿉니다.

### 인용문

```md
> 인용문입니다.
> > 안에 한 번 더 넣을 수 있습니다.
```

> 인용문입니다.
> > 안에 한 번 더 넣을 수 있습니다.

### 링크와 그림

```md
[Fluorite 저장소](https://github.com "마우스를 올리면 보이는 제목")
<https://commonmark.org>
[참조 링크][cm]

![그림 설명](그림.png)

[cm]: https://commonmark.org
```

[Fluorite 저장소](https://github.com "마우스를 올리면 보이는 제목")
<https://commonmark.org>
[참조 링크][cm]

[cm]: https://commonmark.org

### 가로줄

```md
---
```

---

### 글자 그대로 쓰기 (이스케이프)

문법 기호 앞에 `\` 를 붙이면 그대로 나옵니다.

```md
\*별표\*  \# 샵  \==형광펜 아님==  \$달러\$
```

\*별표\*  \# 샵  \==형광펜 아님==  \$달러\$

---

## 2. 코드

### 인라인 코드

```md
변수 `x` 에 `print(x)` 를 씁니다.
코드 안에 ` 를 넣으려면 ``두 개로 `감쌉니다` `` 처럼 씁니다.
```

변수 `x` 에 `print(x)` 를 씁니다.
코드 안에 ` 를 넣으려면 ``두 개로 `감쌉니다` `` 처럼 씁니다.

### 코드 블록

백틱 세 개(```` ``` ````) 뒤에 **언어 이름**을 씁니다. 언어별로 색이 칠해지고 **오른쪽 위에 언어 이름**이 붙습니다.

````md
```python
def 인사(이름):
    return f"안녕, {이름}!"
```
````

```python
def 인사(이름):
    return f"안녕, {이름}!"

print(인사("형석"))   # 안녕, 형석!
```

```cpp
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v{3, 1, 4, 1, 5};
    int sum = 0;
    for (int x : v) sum += x;
    std::cout << "합: " << sum << '\n';
}
```

```java
public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, Fluorite");
    }
}
```

```javascript
const 제곱 = (x) => x ** 2;
console.log([1, 2, 3].map(제곱));   // [1, 4, 9]
```

```c
#include <stdio.h>
int main(void) { printf("%d\n", 42); return 0; }
```

```html
<button class="btn" onclick="alert('클릭')">눌러 보세요</button>
```

```css
.btn { color: #2fb874; border-radius: 6px; }
```

```sql
SELECT 이름, 점수 FROM 학생 WHERE 점수 >= 90 ORDER BY 점수 DESC;
```

```json
{ "이름": "형석", "굳기": 4, "광물": true }
```

```bash
python main.py --input data.csv
```

```powershell
Get-ChildItem C:\Users -Filter *.md
```

```diff
- 바뀌기 전 줄
+ 바뀐 뒤 줄
```

### 자주 쓰는 언어 이름

| 언어 | 쓰는 이름 |
|---|---|
| Python | `python` |
| C / C++ | `c`, `cpp` |
| Java | `java` |
| JavaScript / TypeScript | `javascript` `js`, `typescript` `ts` |
| HTML / CSS | `html`, `css` |
| SQL / JSON / YAML | `sql`, `json`, `yaml` |
| Shell / PowerShell | `bash` `sh`, `powershell` |
| LaTeX | `latex` `tex` |
| R / Go / Rust / Kotlin | `r`, `go`, `rust`, `kotlin` |
| 바뀐 내용 | `diff` |
| 색 없이 글자 그대로 | `text` |

> [!tip] 코드 블록 요령
> - ```` ``` ```` 를 치면 **언어 이름 자동완성**이 뜹니다.
> - 읽기 보기에서는 코드 블록 오른쪽 위의 **복사** 단추로 코드를 복사합니다.
> - 백틱 대신 `~~~` 를 써도 됩니다.
> - 코드 블록 안에 ```` ``` ```` 를 보여 주려면 바깥을 백틱 **네 개**로 감쌉니다 (위의 예처럼).

### 실행 결과처럼 색 없이

````md
```text
합: 14
걸린 시간: 3.2 ms
```
````

```text
합: 14
걸린 시간: 3.2 ms
```

---

## 3. 수식 (LaTeX)

수식은 [KaTeX](https://katex.org) 로 그립니다. 편집하는 중에도 원문에 색이 칠해지고, `$$` 수식은 바로 아래에 결과가 보입니다.

### 인라인 수식과 블록 수식

```md
문장 안의 수식: $E = mc^2$

따로 떨어진 수식:
$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$
```

문장 안의 수식: $E = mc^2$

따로 떨어진 수식:
$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$

> [!warning] 주의
> - 인라인 수식은 `$` 바로 안쪽에 **공백이 없어야** 합니다. `$ x $` 는 수식이 아닙니다.
> - 돈 표시처럼 `$` 를 글자로 쓰려면 `\$` 로 씁니다: \$100
> - `Ctrl+M` 을 누르면 수식 틀을 넣어 줍니다. 수식 안에서 `\` 를 치면 명령어 자동완성이 뜹니다.

### 위첨자 · 아래첨자

| 쓰는 법 | 결과 |
|---|---|
| `x^2` | $x^2$ |
| `x_i` | $x_i$ |
| `x_i^2` | $x_i^2$ |
| `x^{n+1}` (두 글자 이상은 `{}`) | $x^{n+1}$ |
| `a_{ij}` | $a_{ij}$ |
| `e^{-x^2}` | $e^{-x^2}$ |

### 분수 · 근호 · 이항계수

| 쓰는 법 | 결과 |
|---|---|
| `\frac{a}{b}` | $\frac{a}{b}$ |
| `\dfrac{a}{b}` (크게) | $\dfrac{a}{b}$ |
| `\tfrac{1}{2}` (작게) | $\tfrac{1}{2}$ |
| `\sqrt{x}` | $\sqrt{x}$ |
| `\sqrt[3]{x}` | $\sqrt[3]{x}$ |
| `\binom{n}{k}` | $\binom{n}{k}$ |

### 그리스 문자

| 쓰는 법 | 결과 | 쓰는 법 | 결과 |
|---|---|---|---|
| `\alpha` `\beta` `\gamma` | $\alpha\ \beta\ \gamma$ | `\Gamma` `\Delta` | $\Gamma\ \Delta$ |
| `\delta` `\epsilon` `\varepsilon` | $\delta\ \epsilon\ \varepsilon$ | `\Theta` `\Lambda` | $\Theta\ \Lambda$ |
| `\theta` `\lambda` `\mu` | $\theta\ \lambda\ \mu$ | `\Sigma` `\Pi` | $\Sigma\ \Pi$ |
| `\pi` `\rho` `\sigma` | $\pi\ \rho\ \sigma$ | `\Phi` `\Psi` | $\Phi\ \Psi$ |
| `\tau` `\phi` `\varphi` | $\tau\ \phi\ \varphi$ | `\Omega` | $\Omega$ |
| `\chi` `\psi` `\omega` | $\chi\ \psi\ \omega$ | | |

### 연산자와 관계 기호

| 쓰는 법 | 결과 | 쓰는 법 | 결과 |
|---|---|---|---|
| `\times` `\div` `\pm` | $\times\ \div\ \pm$ | `\le` `\ge` `\ne` | $\le\ \ge\ \ne$ |
| `\cdot` `\cdots` `\ldots` | $\cdot\ \cdots\ \ldots$ | `\approx` `\equiv` `\sim` | $\approx\ \equiv\ \sim$ |
| `\infty` `\partial` `\nabla` | $\infty\ \partial\ \nabla$ | `\propto` `\ll` `\gg` | $\propto\ \ll\ \gg$ |
| `\sin x` `\cos x` `\log x` | $\sin x\ \cos x\ \log x$ | `\ln x` `\exp x` | $\ln x\ \exp x$ |
| `\max` `\min` `\det` | $\max\ \min\ \det$ | `\operatorname{rank}` | $\operatorname{rank}$ |

### 합 · 곱 · 극한 · 적분 · 미분

```latex
$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}, \qquad
\prod_{i=1}^{n} i = n!, \qquad
\lim_{x \to 0} \frac{\sin x}{x} = 1
$$

$$
\int_a^b f(x)\,dx, \qquad
\iint_D f(x,y)\,dA, \qquad
\oint_C \mathbf{F}\cdot d\mathbf{r}
$$

$$
\frac{dy}{dx}, \qquad
\frac{\partial f}{\partial x}, \qquad
f'(x),\ f''(x), \qquad
\dot{x},\ \ddot{x}
$$
```

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}, \qquad
\prod_{i=1}^{n} i = n!, \qquad
\lim_{x \to 0} \frac{\sin x}{x} = 1
$$

$$
\int_a^b f(x)\,dx, \qquad
\iint_D f(x,y)\,dA, \qquad
\oint_C \mathbf{F}\cdot d\mathbf{r}
$$

$$
\frac{dy}{dx}, \qquad
\frac{\partial f}{\partial x}, \qquad
f'(x),\ f''(x), \qquad
\dot{x},\ \ddot{x}
$$

### 괄호 크기 맞추기

`\left` 와 `\right` 를 쓰면 안의 내용에 맞춰 괄호가 커집니다.

```latex
$$
\left( \frac{a}{b} \right)^2, \quad
\left[ \sum_{i=1}^n x_i \right], \quad
\left\{ x \mid x > 0 \right\}, \quad
\left| \frac{1}{x} \right|, \quad
\left\langle u, v \right\rangle
$$
```

$$
\left( \frac{a}{b} \right)^2, \quad
\left[ \sum_{i=1}^n x_i \right], \quad
\left\{ x \mid x > 0 \right\}, \quad
\left| \frac{1}{x} \right|, \quad
\left\langle u, v \right\rangle
$$

### 행렬

```latex
$$
\begin{pmatrix} a & b \\ c & d \end{pmatrix}
\quad
\begin{bmatrix} 1 & 0 \\ 0 & 1 \end{bmatrix}
\quad
\begin{vmatrix} a & b \\ c & d \end{vmatrix} = ad - bc
\quad
\begin{pmatrix}
a_{11} & \cdots & a_{1n} \\
\vdots & \ddots & \vdots \\
a_{m1} & \cdots & a_{mn}
\end{pmatrix}
$$
```

$$
\begin{pmatrix} a & b \\ c & d \end{pmatrix}
\quad
\begin{bmatrix} 1 & 0 \\ 0 & 1 \end{bmatrix}
\quad
\begin{vmatrix} a & b \\ c & d \end{vmatrix} = ad - bc
\quad
\begin{pmatrix}
a_{11} & \cdots & a_{1n} \\
\vdots & \ddots & \vdots \\
a_{m1} & \cdots & a_{mn}
\end{pmatrix}
$$

칸은 `&`, 줄은 `\\` 로 나눕니다.

### 경우 나누기 (cases)

```latex
$$
|x| =
\begin{cases}
x & x \ge 0 \text{ 일 때} \\
-x & x < 0 \text{ 일 때}
\end{cases}
$$
```

$$
|x| =
\begin{cases}
x & x \ge 0 \text{ 일 때} \\
-x & x < 0 \text{ 일 때}
\end{cases}
$$

### 여러 줄 정렬 (aligned)

`&` 를 둔 자리끼리 세로로 맞춰집니다. 풀이 과정을 쓸 때 좋습니다.

```latex
$$
\begin{aligned}
(a+b)^2 &= (a+b)(a+b) \\
        &= a^2 + ab + ba + b^2 \\
        &= a^2 + 2ab + b^2
\end{aligned}
$$
```

$$
\begin{aligned}
(a+b)^2 &= (a+b)(a+b) \\
        &= a^2 + ab + ba + b^2 \\
        &= a^2 + 2ab + b^2
\end{aligned}
$$

연립방정식도 같은 방식입니다.

$$
\left\{
\begin{aligned}
2x + 3y &= 7 \\
x - y &= 1
\end{aligned}
\right.
\qquad\Longrightarrow\qquad
x = 2,\ y = 1
$$

### 글꼴 · 꾸밈

| 쓰는 법 | 결과 | 용도 |
|---|---|---|
| `\mathbb{R}` `\mathbb{N}` `\mathbb{Z}` | $\mathbb{R}\ \mathbb{N}\ \mathbb{Z}$ | 수 집합 |
| `\mathbf{v}` | $\mathbf{v}$ | 벡터 (굵게) |
| `\boldsymbol{\alpha}` | $\boldsymbol{\alpha}$ | 그리스 문자 굵게 |
| `\mathcal{L}` | $\mathcal{L}$ | 필기체 |
| `\mathrm{d}x` | $\mathrm{d}x$ | 바로 선 글자 |
| `\vec{v}` `\hat{x}` `\bar{x}` | $\vec{v}\ \hat{x}\ \bar{x}$ | 벡터·단위·평균 |
| `\tilde{x}` `\overline{AB}` | $\tilde{x}\ \overline{AB}$ | 물결·선분 |
| `\text{한글 글자}` | $\text{한글 글자}$ | 수식 안의 일반 글 |

### 화살표 · 집합 · 논리

| 쓰는 법 | 결과 | 쓰는 법 | 결과 |
|---|---|---|---|
| `\to` `\rightarrow` | $\to\ \rightarrow$ | `\in` `\notin` | $\in\ \notin$ |
| `\Rightarrow` `\Leftrightarrow` | $\Rightarrow\ \Leftrightarrow$ | `\subset` `\subseteq` | $\subset\ \subseteq$ |
| `\implies` `\iff` | $\implies\ \iff$ | `\cup` `\cap` `\emptyset` | $\cup\ \cap\ \emptyset$ |
| `\mapsto` `\leftarrow` | $\mapsto\ \leftarrow$ | `\forall` `\exists` `\neg` | $\forall\ \exists\ \neg$ |
| `\uparrow` `\downarrow` | $\uparrow\ \downarrow$ | `\land` `\lor` | $\land\ \lor$ |

### 띄어쓰기

수식 안에서는 공백 문자가 무시되므로 명령으로 띄웁니다.

| 쓰는 법 | 결과 |
|---|---|
| `a\,b` | $a\,b$ |
| `a\ b` | $a\ b$ |
| `a\quad b` | $a\quad b$ |
| `a\qquad b` | $a\qquad b$ |

### 강조 · 색 · 설명 달기

```latex
$$
\boxed{x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}}
\qquad
{\color{red} a^2} + {\color{blue} b^2} = c^2
\qquad
\underbrace{1 + 2 + \cdots + n}_{n \text{개}}
\qquad
\overbrace{x + x + x}^{3x}
$$
```

$$
\boxed{x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}}
\qquad
{\color{red} a^2} + {\color{blue} b^2} = c^2
\qquad
\underbrace{1 + 2 + \cdots + n}_{n \text{개}}
\qquad
\overbrace{x + x + x}^{3x}
$$

### 식 번호

```latex
$$
e^{i\pi} + 1 = 0 \tag{1}
$$
```

$$
e^{i\pi} + 1 = 0 \tag{1}
$$

### 화학식 · 단위 (mhchem)

```latex
$\ce{2H2 + O2 -> 2H2O}$   $\ce{CuSO4.5H2O}$   $\ce{Fe^3+}$   $\ce{N2 + 3H2 <=> 2NH3}$   $\pu{6.02e23 mol-1}$
```

$\ce{2H2 + O2 -> 2H2O}$ · $\ce{CuSO4.5H2O}$ · $\ce{Fe^3+}$ · $\ce{N2 + 3H2 <=> 2NH3}$ · $\pu{6.02e23 mol-1}$

한글(.hwpx)로 내보내면 화학식도 한글 수식으로 바뀝니다.

### 자주 쓰는 수식 모음

```latex
$$
\begin{aligned}
&\text{이차방정식}       && x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a} \\
&\text{오일러 공식}       && e^{i\theta} = \cos\theta + i\sin\theta \\
&\text{테일러 급수}       && f(x) = \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!}(x-a)^n \\
&\text{정규분포}          && f(x) = \frac{1}{\sigma\sqrt{2\pi}}\, e^{-\frac{(x-\mu)^2}{2\sigma^2}} \\
&\text{미적분의 기본 정리} && \int_a^b f'(x)\,dx = f(b) - f(a)
\end{aligned}
$$
```

$$
\begin{aligned}
&\text{이차방정식}       && x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a} \\
&\text{오일러 공식}       && e^{i\theta} = \cos\theta + i\sin\theta \\
&\text{테일러 급수}       && f(x) = \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!}(x-a)^n \\
&\text{정규분포}          && f(x) = \frac{1}{\sigma\sqrt{2\pi}}\, e^{-\frac{(x-\mu)^2}{2\sigma^2}} \\
&\text{미적분의 기본 정리} && \int_a^b f'(x)\,dx = f(b) - f(a)
\end{aligned}
$$

### 말풍선 미리보기

인라인 수식 `$ $` 안에 커서를 잠시(기본 0.4초) 두면 수식 위에 작게 그려진 결과가 뜹니다. 글자를 치거나 커서를 옮기면 사라집니다.
`$$ … $$` 블록은 원문 바로 아래에 결과가 그려집니다. (설정 → 수식·LaTeX 에서 켜고 끄고, 뜨는 시간과 수식 크기를 바꿉니다)

### 수식 계산 – `=` 로 끝내면 답이 붙습니다

```md
$2^{10} =$                         수 계산
$a = 3$, $b = 4$  →  $\sqrt{a^2 + b^2} =$       노트에서 정한 값
$f(x) = x^2 + 1$  →  $f(2) =$, $f'(x) =$         함수 · 도함수
$\frac{d}{dx}(x^2 \sin x) =$        미분 (\frac{d^2}{dx^2} 는 두 번)
$\int x e^x \,dx =$                 부정적분 (+ C)
$\int_0^{\pi} \sin x \,dx =$        정적분
$\text{인수분해}(x^2 - 5x + 6) =$     인수분해 (\operatorname{factor} 도 됨)
$\text{전개}((x+1)^3) =$             전개 (\operatorname{expand})
$x^2 - 4x + 1 = 0 \Rightarrow x =$   방정식의 실근 (\therefore x = 도 됨)
```

$a = 3$, $b = 4$ 이면 $\sqrt{a^2 + b^2} =$ 이고, $\frac{d}{dx}(x^2 \sin x) =$, $\int_0^{\pi} \sin x \,dx =$, $\text{인수분해}(x^2 - 5x + 6) =$, $x^2 - 4x + 1 = 0 \Rightarrow x =$

- 값 정하기는 `문자 = 식` 꼴(`a = 3`, `v_0 = 2.5`, `\theta = \frac{\pi}{6}`, 쉼표로 여러 개)이고, 그 수식보다 뒤에 있는 수식에서 씁니다.
- 답은 화면 · PDF · HTML 에만 보이고 노트 파일에는 쓰지 않습니다. `설정 → 수식 · LaTeX → = 로 끝난 수식의 값` 에서 끕니다.

### LaTeX Suite – 짧게 치면 LaTeX 로 바뀝니다

Obsidian 의 LaTeX Suite 플러그인처럼, 수식 안에서 짧은 글자를 치면 바로 바뀝니다. **글 안**과 **코드 블록 안**에서는 바뀌지 않습니다.

| 어디서 | 치는 글자 | 바뀌는 것 |
|---|---|---|
| 글 안 | `mk` | `$ $` (인라인 수식, 커서는 안) |
| 글 안 | `dm` | `$$ $$` (블록 수식) |
| 수식 안 | `a/` 뒤에 `b` | `\frac{a}{b}` (자동 분수. `(a+b)/` 처럼 괄호도 됨) |
| 수식 안 | `//` | `\frac{ }{ }` (분자 칸부터) |
| 수식 안 | `x1`, 이어서 `2` | `x_{1}`, `x_{12}` (글자 아래첨자) |
| 수식 안 | `sin` `cos` `log` `exp` `arcsin` … | `\sin ` `\cos ` … (앞에 `\` 자동) |
| 수식 안 | `sr` `cb` `td` `rd` `__` | `^{2}` `^{3}` `^{ }` `^{( )}` `_{ }` |
| 수식 안 | `sq` `ee` `invs` `conj` | `\sqrt{ }` `e^{ }` `^{-1}` `^{*}` |
| 수식 안 | `@a` `@b` `@g` `@d` … `@w` | `\alpha` `\beta` `\gamma` `\delta` … `\omega` (대문자는 `@G` `@D` …) |
| 수식 안 | `->` `=>` `<=` `>=` `!=` `~~` `xx` `**` `...` | `\to` `\implies` `\leq` `\geq` `\neq` `\approx` `\times` `\cdot` `\dots` |
| 수식 안 | `RR` `ZZ` `NN` `QQ` `CC` | `\mathbb{R}` `\mathbb{Z}` … |
| 수식 안 | `mbb` `mcal` `mbf` `text` | `\mathbb{ }` `\mathcal{ }` `\mathbf{ }` `\text{ }` |
| 수식 안 | `hat` `bar` `vec` `dot` `und` `box` | `\hat{ }` `\overline{ }` `\vec{ }` `\dot{ }` `\underline{ }` `\boxed{ }` |
| 수식 안 | `xhat` `ybar` `vvec` `adot` `addot` `ntilde` `xund` | `\hat{x}` `\overline{y}` `\vec{v}` `\dot{a}` `\ddot{a}` `\tilde{n}` `\underline{x}` (접미 악센트) |
| 수식 안 | `sum` `prod` `lim` `int` `dint` | `\sum_{n=1}^{\infty}` `\prod` `\lim_{n \to \infty}` `\int` `\int_{0}^{1} … \mathrm{d}x` |
| 수식 안 | `part` `dv` | `\frac{\partial }{\partial }` `\frac{\mathrm{d}}{\mathrm{d}}` |
| 수식 안 | `lr(` `lr[` `lr{` `lr\|` `lra` | `\left( \right)` … (크기가 맞는 괄호) |
| 수식 안 | `pmat` `bmat` `vmat` `cases` `align` `beg` | 행렬·경우 나누기·정렬 환경 |

`$1` `$2` 처럼 칸이 여러 개인 것(`//`, `sum` 등)은 `Tab` 으로 다음 칸으로 갑니다.

펼친 **바로 뒤에 `Ctrl+Z`** 를 누르면 친 글자 그대로(`sum`, `a/`, `x1`) 돌아갑니다. 스니펫을 쓰지 않고 글자 그대로 두고 싶을 때 씁니다.

**수식 기호 팔레트** (`Ctrl+Alt+M`, 명령 팔레트의 "수식 기호 넣기", 휴대폰은 편집 도구 막대의 `#`): 그리스 문자 · 분수 · 적분 · 관계 · 집합 · 화살표 · 악센트 · 괄호 · 행렬 등 기호를 이름(한글·영어)으로 찾아 넣습니다. 수식 밖에서 고르면 `$ $` 로 감싸서 넣습니다.

**이동과 편집**

- **Tab 으로 밖으로**: 닫는 괄호 `)` `]` `}`, `\right)`, `$` 바로 앞에서 `Tab` 을 누르면 그 밖으로 나갑니다.
- **행렬 안**(`pmatrix` `bmatrix` `cases` `aligned` …): `Tab` → ` & `, `Enter` → ` \\ ` 와 줄바꿈.
- **고른 글자 감싸기**: 수식 안에서 글자를 고르고 `/` (분수), `U` (밑괄호), `O` (윗괄호), `B` (상자), `S` (제곱근), `C` (취소선).

```latex
% 이렇게 칩니다                      → 이렇게 됩니다
mk                                   → $|$
a/b  Tab  + c                        → $\frac{a}{b} + c$
x1                                   → $x_{1}$
@l  sin  @t                          → $\lambda \sin \theta$
dm  pmat  1 Tab 2 Enter 3 Tab 4      → 2×2 행렬
```

**내 스니펫**: 설정 → 수식·LaTeX → "내 스니펫" 에서 **스니펫 추가**를 누르고 트리거와 바꿀 글을 적습니다. `$1` `$2` 는 `Tab` 칸, `${1:기본 글}` 은 기본 글이 든 칸, `$0` 은 마지막 커서 자리이고, 바꿀 글은 여러 줄이어도 됩니다.

- **쓰는 곳**: 수식 안 · 글 안(수식 밖, 코드 제외) · 둘 다
- **펼치기**: 바로(트리거를 다 치는 순간) · Tab(트리거 뒤에서 `Tab`). 흔한 낱말은 Tab 이 안전합니다.
- 내 스니펫은 기본 스니펫·자동 아래첨자·자동 분수보다 먼저 적용됩니다. 기본 스니펫은 목록에서 트리거를 눌러 하나씩 끌 수 있습니다.
- 다른 트리거가 먼저 바뀌어 끝까지 칠 수 없는 스니펫이면 편집기가 알려 줍니다.
- 한글 트리거는 글자를 조합하는 동안 바로 펼쳐지지 않으므로 펼치기를 **Tab** 으로 두세요.
- 바꿀 글의 `{{date}}` `{{time}}` `{{date:YYYY년 M월 D일 (ddd)}}` 은 펼치는 순간의 날짜·시각으로 바뀝니다.

"글로 가져오기 · 내보내기" 에서는 한 줄에 `[옵션] 트리거 => 바꿀 글` 로 씁니다 (옵션: `글` · `둘 다` · `Tab`, 줄바꿈은 `⏎`).

```text
vv => \vec{$1}$0
bbR => \mathbb{R}
set => \{ $1 \mid $2 \}$0
dd => \frac{d$1}{d$2}$0
[Tab] eqs => \begin{aligned}⏎	$1 &= $2⏎\end{aligned}
[글, Tab] sig => 홍길동 드림
```

### 콜아웃 · 표 안의 수식

콜아웃과 표 안에서도 수식을 쓸 수 있습니다.

> [!note] 피타고라스 정리
> 직각삼각형에서
> $$
> a^2 + b^2 = c^2
> $$

> [!info] Overleaf 와 다른 점
> Fluorite 의 수식은 **수식 부분만** 그립니다. 다음은 Overleaf(XeLaTeX) 문서에서만 됩니다.
> - `\documentclass`, `\usepackage`, `\section` 같은 문서 명령
> - `\label`, `\ref`, `\eqref` 같은 상호 참조 (Fluorite 에서는 `\tag` 로 번호만 붙임)
> - TikZ 그림, `\ce{}` 화학식 같은 추가 패키지
>
> 보고서 원고는 ```` ```latex ```` 코드 블록에 적어 두면 색이 칠해져서 보기 좋습니다.

```latex
\documentclass{article}
\usepackage{kotex}          % XeLaTeX 에서 한글
\usepackage{amsmath}
\begin{document}
\section{서론}
뉴턴 방법은 식~\eqref{eq:newton} 으로 근을 찾는다.
\begin{equation}
  x_{n+1} = x_n - \frac{f(x_n)}{f'(x_n)} \label{eq:newton}
\end{equation}
\end{document}
```

---

## 4. 표 · 각주

### 표

```md
| 이름 | 점수 | 등급 |
|:---|---:|:---:|
| 가영 | 95 | A |
| 나윤 | 82 | B |
```

| 이름 | 점수 | 등급 |
|:---|---:|:---:|
| 가영 | 95 | A |
| 나윤 | 82 | B |

- 둘째 줄의 `:---` 는 왼쪽, `---:` 는 오른쪽, `:---:` 는 가운데 정렬입니다.
- 칸 안에 `|` 를 쓰려면 `\|` 로 씁니다.
- 편집기에서 표 줄 끝 `Enter` 는 새 행, `Tab` / `Shift+Tab` 은 다음·이전 칸입니다.
- 커서를 표 안에 두면 표 위에 도구 막대가 나와 행 · 열 넣기 · 지우기 · 옮기기, 열 정렬, 칸 너비 맞추기(정리)를 합니다.

### 각주

```md
뉴턴 방법은 2차 수렴합니다.[^1] 이름을 붙일 수도 있습니다.[^출처]

[^1]: 오차가 매번 제곱으로 줄어든다는 뜻입니다.
[^출처]: 수치해석 교재 3장.
```

뉴턴 방법은 2차 수렴합니다.[^1] 이름을 붙일 수도 있습니다.[^출처]

[^1]: 오차가 매번 제곱으로 줄어든다는 뜻입니다.
[^출처]: 수치해석 교재 3장.

각주 내용은 문서 맨 아래에 번호 목록으로 모입니다.

---

## 5. Obsidian 문법

### 형광펜

| 쓰는 법 | 결과 |
|---|---|
| `==형광펜==` | ==형광펜== |
| `=={red}빨강==` | =={red}빨강== |
| `=={파랑}파랑==` | =={파랑}파랑== |
| `=={#ff8800}주황==` | =={#ff8800}주황== |

색 이름: red 빨강 · orange 주황 · yellow 노랑 · green 초록 · cyan 청록 · blue 파랑 · purple 보라 · pink 분홍 · gray 회색, 또는 `#색상코드`.
`Ctrl+Shift+H` 는 기본색, `Ctrl+Alt+H` 는 색 고르기입니다.

### 노트 링크

```md
[[노트 이름]]
[[노트 이름|보일 글자]]
[[노트 이름#제목]]
[[노트 이름#^블록ID]]
```

- 없는 노트는 흐린 색으로 보이고, 누르면 새로 만들어집니다.
- `[[` 를 치면 노트 이름 자동완성이 뜹니다. 한글 초성(`[[ㅁㅂ`)으로도 찾습니다.
- 노트 이름을 바꾸면 다른 노트의 링크도 함께 고쳐집니다.

### 임베드 (다른 노트 · 그림 넣기)

```md
![[노트 이름]]
![[노트 이름#제목]]
![[그림.png]]
![[그림.png|300]]
![[그림.png|300|그림 아래 설명]]
![[책.pdf]]
```

`![[그림.png|300|설명]]` · `![[그림.png|설명]]` 처럼 숫자가 아닌 글을 붙이면 그림 아래에 설명으로 보입니다. 편집 화면에서는 그림 오른쪽 아래 손잡이를 끌어 크기를 바꿉니다.

`[[책.pdf#page=3]]` 처럼 쪽을 붙이면 PDF 보기가 그 쪽에서 열립니다.

그림을 붙여 넣거나(`Ctrl+V`) 끌어다 놓으면 `첨부` 폴더에 저장되고 `![[그림.png]]` 가 들어갑니다.

### 콜아웃

```md
> [!note] 제목
> 내용

> [!tip]- 접힌 상태로 시작
> 눌러야 보입니다.

> [!example] 바깥
> > [!bug] 안쪽 콜아웃
> > 겹쳐 쓸 수 있습니다.
```

> [!note] 제목
> 내용

> [!tip]- 접힌 상태로 시작
> 눌러야 보입니다.

> [!example] 바깥
> > [!bug] 안쪽 콜아웃
> > 겹쳐 쓸 수 있습니다.

종류: note · info · tip · success · question · warning · danger · bug · example · quote · abstract · todo · failure
(`-` 는 접혀서, `+` 는 펼쳐져서 시작)

### 태그

```md
#과제 #수학/미적분
```

#과제 #수학/미적분

누르면 같은 태그가 붙은 노트 목록이 나옵니다.

### 주석 (보이지 않는 글)

```md
보이는 글 %%보이지 않는 글%% 보이는 글

%%
여러 줄 주석도
됩니다.
%%
```

보이는 글 %%보이지 않는 글%% 보이는 글

읽기 보기, PDF, 내보내기에서는 주석이 빠집니다. `Ctrl+/` 로 넣습니다.

### 블록 ID

```md
이 문단을 다른 곳에서 가리키고 싶습니다. ^key-point

[[#^key-point|위 문단으로 가기]]
```

이 문단을 다른 곳에서 가리키고 싶습니다. ^key-point

[[#^key-point|위 문단으로 가기]]

### 속성 (YAML 머리말)

노트 **맨 앞**에 `---` 두 줄 사이로 `키: 값` 을 적으면 속성이 됩니다 (Obsidian 의 Properties). 읽기 보기와 편집기(커서가 밖에 있을 때)에서 표로 보이고, 커서를 넣으면 원문을 고칩니다.

```md
---
tags: [수학, 과제]
aliases:
  - 미적분 노트
완료: false
참고: "[[다른 노트]]"
---
```

- `tags` (또는 `태그`): 태그 목록·`tag:` 검색에 들어갑니다.
- `aliases` (또는 `별칭`): `[[미적분 노트]]` 처럼 별칭으로도 이 노트를 링크할 수 있습니다.
- `true`/`false` 는 체크박스, `[[링크]]` 와 `https://…` 는 누를 수 있는 링크로 보입니다.
- 명령 팔레트의 **속성 추가**로 만들고, 설정 → 읽기 보기 → 속성 보기에서 숨기거나 원문으로 둘 수 있습니다.
- 안이 `키: 값` 모양이 아니면(예: `---` 사이에 그냥 문장) 속성이 아니라 CommonMark 그대로 가로줄·제목이 됩니다.

### 템플릿

설정 → 템플릿에서 정한 폴더(기본 `템플릿`)의 노트를 **템플릿 넣기** 명령(또는 `/템플릿`)으로 커서 자리에 넣습니다.

| 쓰는 글 | 바뀌는 것 |
|---|---|
| `{{title}}` | 지금 노트 이름 |
| `{{date}}` · `{{time}}` | 오늘 날짜 · 지금 시각 (설정의 형식) |
| `{{date:YYYY년 M월 D일 (ddd)}}` · `{{time:HH:mm:ss}}` | 직접 정한 형식 |

템플릿에 속성이 있으면 노트에 없는 키만 합칩니다. 오늘의 노트 템플릿에서도 같은 변수를 씁니다.

### / 명령

줄 처음이나 띄어쓰기 뒤에서 `/` 를 치면 명령 목록이 뜹니다. `/표` → 표 넣기, `/콜아웃`, `/제목 2`, `/템플릿`, `/수식 기호` … (한글 초성도 됩니다: `/ㅍ`). 주소(`https://…`) 안의 `/` 에서는 뜨지 않습니다.

---

## 6. Fluorite 만의 문법

| 문법 | 쓰는 법 | 결과 |
|---|---|---|
| 밑줄 | `++중요한 개념++` | ++중요한 개념++ |
| 읽기 표기 (루비) | `{螢石\|형석}` | {螢石\|형석} |
| 글자마다 읽기 | `{螢石\|형\|석}` | {螢石\|형\|석} |
| 아래에 읽기 | `{螢石\|\|형석}` | {螢石\|\|형석} |
| 위·아래 함께 | `{東京\|とう\|きょう\|\|Tō\|kyō}` | {東京\|とう\|きょう\|\|Tō\|kyō} |
| 위첨자 | `x^2^` | x^2^ |
| 아래첨자 | `H~2~O` | H~2~O |
| 키 표시 | `{{Ctrl+Shift+P}}` | {{Ctrl+Shift+P}} |
| 유니코드 | `U+1F48E` | U+1F48E |
| 유니코드 여러 개를 한 글자로 | `\u{1F469 200D 1F52C}` | \u{1F469 200D 1F52C} |
| 유니코드 표기 그대로 | `\U+1F48E` | \U+1F48E |

- 위·아래첨자는 안에 **공백이 없어야** 합니다. 수식 안에서는 `$x^2$` 처럼 LaTeX 문법을 씁니다.
- 읽기 표기의 `||` 뒤는 **아래**에 붙습니다. 위 읽기 없이 `{바탕||아래}`, 둘 다 `{바탕|위||아래}`, 글자마다 `{漢字|かん|じ||kan|ji}`. (`||` 는 전에는 쓸 수 없던 모양이라 예전 노트와 겹치지 않습니다)
- 밑줄은 `Ctrl+U`, 읽기 표기는 `Alt+R`(위) · `Alt+Shift+R`(아래) 로 넣습니다.

자주 쓰는 유니코드:

| 코드 | 글자 | 코드 | 글자 |
|---|---|---|---|
| `U+2192` | U+2192 | `U+2103` | U+2103 |
| `U+221E` | U+221E | `U+2248` | U+2248 |
| `U+2713` | U+2713 | `U+00B1` | U+00B1 |

### 문법 겹쳐 쓰기

글자 꾸미기는 서로 안에 넣을 수 있습니다. `**"인용"**은`, `**$x^2$**의`, `**[[노트]]**를` 처럼 **기호 바로 뒤에 조사가 붙어도** 됩니다. (CommonMark 는 닫는 `**` 앞이 문장부호이고 뒤에 글자가 바로 붙으면 닫지 않습니다. Fluorite 는 한글·한자·가나가 붙은 경우만 공백처럼 봅니다. 영어 글에서는 CommonMark 와 똑같습니다.)

**안에 쓸 수 있는 것**

| 바깥 문법 | 안에 쓸 수 있는 것 | 예 |
|---|---|---|
| 굵게 · 기울임 · 취소선 | 모든 인라인 문법 (형광펜 · 밑줄 · 수식 · 링크 · 루비 · 첨자 · 태그 · 키 · 코드) | `**==$x^2$==**는` |
| 형광펜 · 밑줄 | 모든 인라인 문법 | `==**{漢字\|かんじ}**==` |
| 링크 글 `[글](주소)` | 링크를 뺀 모든 인라인 문법 | `[**굵게** $x$](https://…)` |
| 노트 링크 별칭 `[[노트\|별칭]]` | 링크를 뺀 인라인 문법 | `[[노트\|**굵은** 별칭]]` |
| 루비 바탕 · 읽기 `{바탕\|읽기}` | 서식 · 수식 · 코드 | `{**漢字**\|かんじ}`, `{$x$\|엑스}`, `{$\|x\|$\|절댓값}` |
| 위첨자 · 아래첨자 | 서식 · 수식 · 코드 · 노트 링크 | `x^**2**^`, `x^$n+1$^`, `^[[노트 이름]]^` |
| 제목 · 목록 · 할 일 · 인용 · 콜아웃 · 각주 | 모든 인라인 문법 | `# {漢字\|かんじ} 정리` |
| 표 칸 | 모든 인라인 문법. 루비 · `[[노트\|별칭]]` · `![[그림.png\|200]]` · `$\|x\|$` · `` `a\|b` `` 안의 `\|` 는 칸 나눔으로 읽지 않습니다 | `\| {漢字\|かんじ} \| $\|x\|$ \|` |
| 콜아웃 · 인용 · 목록 | 블록 문법도 (표 · 코드 블록 · 수식 블록 · 다른 콜아웃) | `> [!note]` 안의 `> - [ ] 할 일` |

**겹쳐 쓸 수 없는 것과 까닭**

| 조합 | 까닭 | 대신 |
|---|---|---|
| `` `코드` `` · 코드 블록 안의 다른 문법 | 코드는 글자를 그대로 보이게 하는 문법입니다 | — |
| `$수식$` 안의 마크다운 | 수식 안은 LaTeX 입니다 | `\textbf{굵게}`, `\color{red}{빨강}`, `\underline{밑줄}` |
| 링크 안의 링크 · 태그 (`[[노트\|[글](주소)]]`, `[#태그](주소)`, `[[노트\|#태그]]`) | HTML 링크는 겹칠 수 없습니다. 링크 안의 `#태그` 는 글자로 보입니다 | 링크를 나란히 둡니다 |
| 루비 안의 루비 · 키 표시 (`{{漢字\|かんじ}\|읽기}`, `{{{Ctrl}}\|읽기}`) | 중괄호가 겹치면 키 표시 `{{Ctrl}}` 와 구별할 수 없습니다 | 위·아래 루비 `{바탕\|위\|\|아래}`, 키 표시는 루비 밖에 |
| 글자마다 읽기 + 서식이 있는 바탕 `{**漢字**\|かん\|じ}` | 글자를 나누는 자리와 서식 기호가 겹칩니다 (읽기를 한데 모아 붙입니다) | 서식을 밖에: `**{漢字\|かん\|じ}**` |
| 키 표시 `{{ }}` 안의 서식 | 키 이름은 글자 그대로 보입니다 | — |
| 주석 `%% %%` 안 | 숨기는 글이라 그리지 않습니다 | — |
| 단어 안의 `_기울임_` (`가_나_다`, `_기울임_은`) | `보고서_최종_2.hwp` 같은 이름을 지키려고 `_` 는 단어 안에서 열고 닫지 않습니다 | `*기울임*은` 처럼 `*` |
| 첨자 안의 공백 `^두 단어^` | `2^10 그리고 3^5` 같은 글이 첨자가 되지 않게 공백을 막습니다 | `<sup>두 단어</sup>`, 수식 `$x^{a b}$` |
| 글자에 바로 붙은 태그 `a#태그` | 주소의 `#` 와 겹칩니다 | 앞에 공백이나 서식 기호: `**#태그**`, `(#태그)` |
| 같은 기호 겹치기 (`**…*…*…**` 는 되지만 `====형광====`, `~~~~취소~~~~` 는 안 됨) | 같은 기호는 가장 가까운 짝끼리 닫히고, 줄 처음의 `~~~` 는 코드 블록입니다 | 다른 꾸미기와 섞어 씁니다 |

### 함수 그래프

````md
```graph
y = sin(x)
y = cos(x)
x: -2pi ~ 2pi
점 (pi/2, 1) 꼭대기
```
````

```graph
y = sin(x)
y = cos(x)
x: -2pi ~ 2pi
점 (pi/2, 1) 꼭대기
```

| 줄 | 뜻 |
|---|---|
| `y = x^2 - 1`, `f(x) = 2x + 1`, `sqrt(x)` | 곡선 (식만 써도 됩니다) |
| `x = 2` | 세로줄 |
| `x: -5 ~ 5`, `y: -1 ~ 1` | 보이는 범위 |
| `점 (1, 2) 이름` | 점과 이름 |
| `# 설명` | 주석 |

### 다이어그램 (Mermaid)

````md
```mermaid
flowchart LR
  A[물·이산화탄소] -->|빛| B(광합성)
  B --> C[포도당] & D[산소]
```
````

```mermaid
flowchart LR
  A[물·이산화탄소] -->|빛| B(광합성)
  B --> C[포도당] & D[산소]
```

`flowchart`, `sequenceDiagram`, `classDiagram`, `stateDiagram`, `gantt`, `pie`, `mindmap` 등을 쓸 수 있습니다.

### 시간표

````md
```시간표
요일: 월, 화, 수, 목, 금
1교시 09:00: 국어, 수학, 영어, 과학, 체육
2교시 10:00: [[수학]], -, 국어, 음악, 미술
점심
3교시: 영어, 과학, 수학, 국어, 자율
```
````

```시간표
요일: 월, 화, 수, 목, 금
1교시 09:00: 국어, 수학, 영어, 과학, 체육
2교시 10:00: [[수학]], -, 국어, 음악, 미술
점심
3교시: 영어, 과학, 수학, 국어, 자율
```

| 줄 | 뜻 |
|---|---|
| `요일: 월, 화, 수` | 열 이름. `요일:` 은 빼도 되고, 이 줄이 없으면 월~금 |
| `1교시 09:00: 국어, 수학` | 교시(와 시각) · 과목을 쉼표로. 빈 시간은 `-` |
| `점심` | `:` 가 없는 줄은 가로로 한 칸 |

같은 과목은 같은 색, 오늘 요일 열은 테두리로 표시됩니다. 언어 이름은 `timetable` 도 됩니다.

---

## 7. HTML · 특수 문자

HTML 을 그대로 쓸 수 있습니다.

```html
<span style="color: #e06c75">빨간 글씨</span>, <kbd>Ctrl</kbd> + <kbd>C</kbd>, H<sub>2</sub>O, x<sup>2</sup>

<details>
<summary>눌러서 펼치기</summary>

안에서도 **마크다운**을 쓸 수 있습니다.

</details>
```

<span style="color: #e06c75">빨간 글씨</span>, <kbd>Ctrl</kbd> + <kbd>C</kbd>, H<sub>2</sub>O, x<sup>2</sup>

<details>
<summary>눌러서 펼치기</summary>

안에서도 **마크다운**을 쓸 수 있습니다.

</details>

HTML 문자 참조도 됩니다: `&copy;` → &copy;, `&#128142;` → &#128142;, `&rarr;` → &rarr;

---

## 8. 단축키 요약

| 동작 | 단축키 |
|---|---|
| 굵게 / 기울임 / 밑줄 | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` |
| 형광펜 / 형광펜 색 고르기 | `Ctrl+Shift+H` / `Ctrl+Alt+H` |
| 취소선 / 인라인 코드 | `Ctrl+Shift+X` / ``Ctrl+` `` |
| 링크 / 읽기 표기 (위 · 아래) | `Ctrl+K` / `Alt+R` · `Alt+Shift+R` |
| 수식 / 주석 | `Ctrl+M` / `Ctrl+/` |
| 할 일 체크 | `Ctrl+Enter` |
| 자동완성 열기 | `Ctrl+Space` |
| 편집 ↔ 읽기 | `Ctrl+E` |
| 명령 팔레트 / 노트 찾기 | `Ctrl+P` / `Ctrl+O` |
| 전체 검색 / 그래프 | `Ctrl+Shift+F` / `Ctrl+Shift+G` |
| 찾기·바꾸기 | `Ctrl+F` |
| 설정 | `Ctrl+,` |
| 접기 / 펼치기 (편집기) | `Ctrl+Shift+[` / `Ctrl+Shift+]` |
| 모두 접기 / 모두 펼치기 | `Ctrl+Alt+[` / `Ctrl+Alt+]` |
| 수식 기호 팔레트 | `Ctrl+Alt+M` |
