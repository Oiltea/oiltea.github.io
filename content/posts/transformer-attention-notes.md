---
title: "从线性代数理解 Scaled Dot-Product Attention"
description: "用矩阵乘法、方差缩放与 Softmax 数值稳定性拆解 Transformer 注意力机制，附带 TypeScript 类型化实现示例。"
pubDate: 2026-12-13
category: "技术"
tags: ["深度学习", "数学", "TypeScript"]
visibility: "public"
draft: false
---

> 这是一篇用于验证**硬核排版能力**的示例文章，包含行内与块级 LaTeX 公式、多级标题目录（TOC）以及双主题代码高亮。

## 1. 注意力机制的核心公式

给定查询矩阵 $Q \in \mathbb{R}^{n \times d_k}$、键矩阵 $K \in \mathbb{R}^{m \times d_k}$ 和值矩阵 $V \in \mathbb{R}^{m \times d_v}$，缩放点积注意力（Scaled Dot-Product Attention）定义为：

$$
\operatorname{Attention}(Q, K, V) = \operatorname{softmax}\!\left(\frac{Q K^\top}{\sqrt{d_k}}\right) V
$$

其中 $\operatorname{softmax}$ 沿每一行归一化，对于向量 $z = (z_1, \dots, z_m)$ 有：

$$
\operatorname{softmax}(z)_i = \frac{e^{z_i - \max_j z_j}}{\sum_{k=1}^{m} e^{z_k - \max_j z_j}}
$$

减去 $\max_j z_j$ 不会改变数学结果，但可以有效避免指数运算上溢（Overflow）。

## 2. 为什么要除以 $\sqrt{d_k}$？

假设 $q, k \in \mathbb{R}^{d_k}$ 的各个分量相互独立，且均服从均值 $0$、方差 $1$ 的分布：

- 期望：$\mathbb{E}[q \cdot k] = \sum_{i=1}^{d_k} \mathbb{E}[q_i]\mathbb{E}[k_i] = 0$
- 方差：$\operatorname{Var}(q \cdot k) = \sum_{i=1}^{d_k} \operatorname{Var}(q_i k_i) = d_k$

当维度 $d_k$ 很大时，点积结果的方差会线性放大，导致 $\operatorname{softmax}$ 进入梯度极小的饱和区。除以 $\sqrt{d_k}$ 后，方差重新拉回 $1$：

$$
\operatorname{Var}\!\left(\frac{q \cdot k}{\sqrt{d_k}}\right) = \frac{d_k}{(\sqrt{d_k})^2} = 1
$$

## 3. 用 TypeScript 写一个数值稳定的 Softmax

下面这段代码顺便演示 TypeScript 的类型标注（参数类型 `readonly number[]` 与返回值类型 `number[]`）：

```ts
/**
 * 数值稳定的 Softmax 实现
 */
export function softmax(logits: readonly number[]): number[] {
  if (logits.length === 0) {
    return [];
  }

  const maxLogit = Math.max(...logits);
  const exps = logits.map((x) => Math.exp(x - maxLogit));
  const sumExp = exps.reduce((acc, val) => acc + val, 0);

  return exps.map((val) => val / sumExp);
}

const scores = [2.0, 1.0, 0.1];
console.log(softmax(scores)); // [0.659..., 0.242..., 0.098...]
```

## 4. 小结

- **数学直觉**：缩放因子 $\frac{1}{\sqrt{d_k}}$ 本质上是保持点积结果的方差恒定。
- **工程实现**：实现 $\operatorname{softmax}$ 时务必先做 `x - max(x)` 平移。
