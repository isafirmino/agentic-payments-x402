import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextoSeguro } from '../src/componentes/TextoSeguro.js';

describe('TextoSeguro', () => {
  it('formata parágrafos, negrito e listas de forma segura', () => {
    const { container } = render(
      <TextoSeguro
        texto={
          'Recomendação: sessão das **16:00**.\nSegunda linha do parágrafo.\n\n- **Barco pela baía**: R$ 132,00\n* **Vagas**: 8 disponíveis'
        }
      />,
    );

    expect(screen.getByText('16:00').tagName).toBe('STRONG');
    expect(screen.getByText('Barco pela baía').tagName).toBe('STRONG');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(container.querySelectorAll('br')).toHaveLength(1);
  });

  it('nunca interpreta HTML nem cria links a partir do texto do agente', () => {
    const malicioso =
      '<script>alert("xss")</script> <img src=x onerror=alert(1)> <a href="https://golpe.exemplo">clique</a> [site](https://golpe.exemplo)';
    const { container } = render(<TextoSeguro texto={malicioso} />);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('<script>alert("xss")</script>');
    expect(container.textContent).toContain('[site](https://golpe.exemplo)');
  });
});

it('mostra itálico sem deixar asterisco na tela', () => {
  render(<TextoSeguro texto={'**14:30** *(já passou)* e 2 * 3 * 4'} />);
  expect(screen.getByText('(já passou)').tagName).toBe('EM');
  expect(screen.getByText('14:30').tagName).toBe('STRONG');
  expect(screen.getByText(/2 \* 3 \* 4/)).toBeInTheDocument();
});
