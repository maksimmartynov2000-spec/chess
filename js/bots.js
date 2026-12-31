// Соперники — обитатели замка. Каждый — примерная сила, любимые дебюты, что он переоценивает (love) и чего не замечает (blind); как из этого получается ход — js/mind.js.
// rate — примерный рейтинг; skill — умение для js/mind.js, при котором он в турнире и вышел таким (tools/check-bots.mjs): менялся характер — подобрать заново.
// love: attack — тянет к чужому королю, take — жадность, trade — размены, wall — пешечная стена, knight, bishop, queen — любимая фигура, castle — рокировка, trick — приманки.
// blind — на сколько пунктов труднее заметить: d — диагонали, n — ходы коня, f — вилки конём, k — угрозу своему королю, g — ловушку на взятии. С минусом — видит лучше других.
// pace — темп: сколько думает по сравнению с другими. wise — без книги играет хуже, end — чем меньше фигур, тем точнее. book — строки ходов за белых и за чёрных.
import { decide, fromBook, plan } from './mind.js';

export const BOTS = [
  { id: 'fitil', name: 'Фитиль', title: 'юный оруженосец', rate: 400, skill: 380, pace: .8, love: { attack: 1, queen: 1.1 }, blind: { d: 120, k: 120 },
    about: 'Рвётся в бой и рано выводит ферзя. Дальних слонов не видит.',
    say: { start: 'Ой, моя очередь? Я готов!', take: 'Получилось! Вы видели?', lose: 'Ай! Эта мне нравилась.', check: 'Шах! Я правильно говорю?', win: 'Я выиграл? Правда?', end: 'Ух, здорово вы! Ещё раз?', draw: 'Ничья! Это почти победа.' },
    book: { w: ['e2e4 e7e5 d1h5', 'e2e4 e7e5 f1c4 b8c6 d1f3', 'e2e4 c7c5 f1c4', 'e2e4 e7e6 f1c4', 'e2e4 d7d5 e4d5'],
      b: ['e2e4 e7e5 g1f3 d8f6', 'e2e4 e7e5 f1c4 d8h4', 'd2d4 d7d5 c2c4 c8f5', 'e2e4 e7e5 b1c3 f8c5'] } },
  { id: 'pyshka', name: 'Пышка', title: 'повариха замка', rate: 600, skill: 425, love: { take: 1.5 }, blind: { g: 180 },
    about: 'Съедает всё, что плохо лежит, и попадается на приманку.',
    say: { start: 'Садитесь, пока не остыло.', take: 'М-м, свеженькое.', lose: 'Эй, это было на ужин!', check: 'Король-то подгорает!', win: 'Добавки не будет.', end: 'Ну всё, объелась. Ваша взяла.', draw: 'Поделим поровну.' },
    book: { w: ['e2e4 e7e5 g1f3 b8c6 f1c4', 'e2e4 d7d5 e4d5 d8d5 b1c3', 'd2d4 d7d5 c2c4', 'e2e4 e7e5 d2d4 e5d4 d1d4', 'e2e4 c7c5 d2d4 c5d4 d1d4'],
      b: ['e2e4 d7d5 e4d5 d8d5', 'd2d4 d7d5 c2c4 d5c4', 'e2e4 e7e5 f2f4 e5f4', 'e2e4 e7e5 d2d4 e5d4', 'd2d4 e7e5 d4e5'] } },
  { id: 'skrip', name: 'Скрип', title: 'привратник', rate: 800, skill: 730, love: { wall: 1.8, trade: -.8 }, blind: { n: 170 },
    about: 'Запирает ворота пешками. Коней через стену не ждёт.',
    say: { start: 'Стой, кто идёт?', take: 'Без пропуска нельзя.', lose: 'Дверь чинить надо…', check: 'Короля вызывают к воротам.', win: 'Ворота закрыты.', end: 'Проходите. Ключ у вас.', draw: 'Постоим вдвоём.' },
    book: { w: ['d2d4 d7d5 e2e3 g8f6 f1d3 e7e6 f2f4 f8e7 g1f3 e8g8 c2c3', 'd2d4 g8f6 e2e3 e7e6 f1d3 d7d5 f2f4', 'd2d4 e7e6 e2e3 d7d5 f1d3 g8f6 f2f4', 'd2d4 d7d6 e2e3 g8f6 c2c3'],
      b: ['d2d4 d7d5 c2c4 e7e6 b1c3 f7f5 g1f3 c7c6', 'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6', 'e2e4 e7e6 d2d4 d7d5 b1c3 d5e4', 'd2d4 e7e6 c2c4 f7f5 b1c3 g8f6'] } },
  { id: 'moh', name: 'Дед Мох', title: 'садовник замка', rate: 1000, skill: 760, pace: 1.3, love: { trade: 1.4, castle: 1.2 }, blind: { f: 140 },
    about: 'Бережёт фигуры, охотно меняется. Вилки замечает поздно.',
    say: { start: 'Садитесь. Спешить нам некуда.', take: 'Сорняк — в корзину.', lose: 'Что ж, вырастет новая.', check: 'Королю сквозит.', win: 'Терпение, терпение.', end: 'Славно сыграно.', draw: 'Вот и посидели.' },
    book: { w: ['e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 e1g1 d7d6 c2c3', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 e1g1', 'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5 g1f3 g8f6 f1d3', 'e2e4 c7c5 g1f3 d7d6 f1b5 c8d7 b5d7', 'e2e4 c7c6 d2d4 d7d5 e4d5 c6d5 f1d3'],
      b: ['e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4', 'e2e4 e7e5 g1f3 d7d6 d2d4 e5d4 f3d4 g8f6', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8', 'd2d4 d7d5 g1f3 g8f6 c1f4 c8f5', 'e2e4 e7e5 b1c3 g8f6'] } },
  { id: 'soroka', name: 'Сорока', title: 'гонец', rate: 1200, skill: 945, pace: .65, love: { knight: 1.5 }, blind: { n: -160, f: -220, k: 220 },
    about: 'Скачет конями и ищет вилки. О своём короле забывает.',
    say: { start: 'Я быстро! У меня ещё письма.', take: 'Прихватила по дороге.', lose: 'Обронила. Бывает.', check: 'Срочное королю!', win: 'Доставлено.', end: 'Письмо не дошло…', draw: 'Разлетелись.' },
    book: { w: ['e2e4 e7e5 b1c3 g8f6 g1f3 b8c6 f1b5', 'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6 d2d4 e5d4 f3d4', 'b1c3 d7d5 e2e4 d5d4 c3e2', 'e2e4 c7c5 b1c3 b8c6 g1f3', 'g1f3 d7d5 b1c3 g8f6', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5'],
      b: ['e2e4 g8f6 e4e5 f6d5 d2d4 d7d6 g1f3 c8g4', 'e2e4 g8f6 b1c3 d7d5', 'e2e4 b8c6 d2d4 d7d5', 'd2d4 g8f6 c2c4 b8c6', 'd2d4 g8f6 g1f3 b8c6', 'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4'] } },
  { id: 'svitok', name: 'Свиток', title: 'летописец', rate: 1400, skill: 1175, pace: 1.15, love: { castle: .6 }, blind: {}, wise: true,
    about: 'Помнит начала наизусть. Когда книга кончается, теряется.',
    say: { start: 'Глава первая.', take: 'Так и запишем.', lose: 'Клякса…', check: 'Об этом сложат песню.', win: 'Конец главы.', end: 'Перепишу эту страницу.', draw: 'Летопись умалчивает.' },
    book: { w: ['e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 f1e2 e7e5 d4b3', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7 f2f4', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6', 'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5 f1d3', 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6 c1g5', 'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3'],
      b: ['e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8', 'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 b1c3 f8b4', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6 g5h4 b7b6', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5 c1g5 f8e7 e2e3 c7c6', 'd2d4 d7d5 g1f3 g8f6 c2c4 e7e6 b1c3 f8e7', 'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5', 'g1f3 d7d5 d2d4 g8f6 c2c4 e7e6', 'e2e4 e7e5 b1c3 g8f6 f2f4 d7d5'] } },
  { id: 'garda', name: 'Гарда', title: 'капитан стражи', rate: 1600, skill: 1355, love: { attack: 1.4, castle: .6 }, blind: { k: 160 },
    about: 'Идёт на вашего короля. Своего прикрывает хуже.',
    say: { start: 'К доске. Без поблажек.', take: 'Минус один.', lose: 'Запомню.', check: 'Шах. Защищайтесь.', win: 'Стража не спит.', end: 'Достойный удар.', draw: 'Разойдёмся миром. Сегодня.' },
    book: { w: ['e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 c6a5 c4b5 c7c6', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b2b4 c5b4 c2c3 b4a5 d2d4', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6 c1e3 f8g7 f2f3 e8g8 d1d2', 'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6 f1d3', 'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6 f1d3', 'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g2g4 f5e4 f2f3', 'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 f2f4'],
      b: ['e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6 c1e3 f8g7 f2f3 e8g8', 'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5', 'd2d4 g8f6 g1f3 g7g6 c1f4 f8g7 e2e3 e8g8', 'e2e4 c7c5 c2c3 g8f6 e4e5 f6d5', 'c2c4 g8f6 b1c3 g7g6 e2e4 d7d6'] } },
  { id: 'bubenec', name: 'Бубенец', title: 'придворный шут', rate: 1800, skill: 1690, pace: .85, love: { trick: 1.6, attack: .5 }, blind: { g: 90 },
    about: 'Дарит фигуры со смыслом. Подумайте, прежде чем брать.',
    say: { start: 'Угадайте, где подвох.', take: 'Оп! И нету.', lose: 'А это вам подарок. Наверное.', check: 'Ваше величество, дзынь!', win: 'Шутка удалась.', end: 'Вот это номер! Браво.', draw: 'Смешно обоим.' },
    book: { w: ['e2e4 e7e5 f2f4 e5f4 g1f3 g7g5 h2h4 g5g4 f3e5', 'e2e4 e7e5 f2f4 e5f4 f1c4 d8h4 e1f1', 'e2e4 e7e5 d2d4 e5d4 c2c3 d4c3 f1c4 c3b2 c1b2', 'e2e4 c7c5 d2d4 c5d4 c2c3 d4c3 b1c3 b8c6 g1f3', 'e2e4 e7e6 d2d4 d7d5 b1c3 f8b4 c1d2', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 f2f3', 'e2e4 e7e5 f2f4 f8c5 g1f3 d7d6'],
      b: ['d2d4 g8f6 c2c4 e7e5 d4e5 f6g4 c1f4 b8c6 g1f3 f8b4', 'e2e4 e7e5 g1f3 b8c6 f1b5 f7f5', 'e2e4 e7e5 g1f3 f7f5', 'd2d4 d7d5 c2c4 e7e5 d4e5 d5d4 g1f3 b8c6', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 f8c5', 'd2d4 g8f6 c2c4 c7c5 d4d5 b7b5', 'e2e4 e7e5 b1c3 g8f6 f2f4 d7d5'] } },
  { id: 'alembik', name: 'Алембик', title: 'алхимик', rate: 2000, skill: 1755, love: { bishop: 1.7 }, blind: { d: -150, n: 90 },
    about: 'Заряжает длинные диагонали слонами. Коней недолюбливает.',
    say: { start: 'Приступим к опыту.', take: 'Реакция пошла.', lose: 'Осадок выпал.', check: 'Король, вы закипаете.', win: 'Формула верна.', end: 'Колба лопнула. Любопытно.', draw: 'Нейтральный раствор.' },
    book: { w: ['c2c4 e7e5 g2g3 g8f6 f1g2 d7d5 c4d5 f6d5 b1c3 d5b6 g1f3 b8c6 e1g1', 'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d4 e8g8 c2c4', 'd2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7 g1f3 e8g8 e1g1', 'g1f3 g8f6 g2g3 g7g6 f1g2 f8g7 e1g1 e8g8 d2d4 d7d6 c2c4', 'b2b3 e7e5 c1b2 b8c6 e2e3 g8f6 f1b5', 'c2c4 c7c5 g2g3 g7g6 f1g2 f8g7 b1c3 b8c6'],
      b: ['e2e4 g7g6 d2d4 f8g7 b1c3 d7d6 g1f3 g8f6 f1e2 e8g8', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5 e1g1 b8c6', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8a6 b2b3 f8b4 c1d2 b4e7', 'd2d4 g8f6 g1f3 g7g6 c2c4 f8g7 b1c3 e8g8', 'c2c4 g7g6 b1c3 f8g7 g2g3 c7c5 f1g2 b8c6', 'g1f3 g7g6 d2d4 f8g7 c2c4 g8f6'] } },
  { id: 'ineya', name: 'Инея', title: 'хозяйка северной башни', rate: 2200, skill: 1840, pace: 1.25, love: { trade: 1.2, castle: .6 }, blind: {}, end: true,
    about: 'Меняет ферзей и дожимает в конце. Торопиться не любит.',
    say: { start: 'Не замёрзнете?', take: 'Холодно и точно.', lose: 'Растает и это.', check: 'Королю пора в тепло.', win: 'Зима всегда приходит.', end: 'Оттепель. Редкость.', draw: 'Лёд не тронулся.' },
    book: { w: ['d2d4 d7d5 c1f4 g8f6 e2e3 c7c5 c2c3 b8c6 b1d2 e7e6 g1f3 f8d6 f4g3', 'd2d4 g8f6 c1f4 g7g6 e2e3 f8g7 g1f3 e8g8 f1e2 d7d6 h2h3', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5 c1g5 f8e7 e2e3 c7c6 d1c2', 'd2d4 d7d5 c2c4 c7c6 c4d5 c6d5 b1c3 g8f6 g1f3 b8c6 c1f4', 'd2d4 e7e6 c2c4 g8f6 g1f3 d7d5 b1c3'],
      b: ['e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6 d4e5 d6f5 d1d8 e8d8', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6 g1f3 b8d7', 'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5', 'd2d4 d7d5 c2c4 c7c6 b1c3 g8f6 e2e3 e7e6 g1f3 b8d7', 'c2c4 c7c6 g1f3 d7d5 g2g3 g8f6'] } },
  { id: 'obsidian', name: 'Обсидиан', title: 'хранитель зала', rate: 2400, skill: 1940, love: {}, blind: {},
    about: 'Старейшая статуя. Почти не ошибается.',
    say: { start: 'Я ждал.', take: 'Предсказуемо.', lose: 'Любопытно.', check: 'Шах.', win: 'Камень помнит.', end: 'Впервые за сто лет.', draw: 'Равновесие.' },
    book: { w: ['e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5 d4b3 c8e6 f2f3', 'd2d4 g8f6 c2c4 e7e6 g1f3 d7d5 b1c3 f8e7 c1f4 e8g8 e2e3', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 e7e6 e2e3 b8d7 d1c2', 'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5 f1g2', 'g1f3 d7d5 g2g3 g8f6 f1g2 c7c6 e1g1'],
      b: ['e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 f1e2 e7e5', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 c2c3 d7d6', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5', 'd2d4 g8f6 c2c4 e7e6 g1f3 d7d5 b1c3 f8e7 c1g5 h7h6 g5h4 e8g8', 'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5', 'g1f3 d7d5 d2d4 g8f6 c2c4 e7e6 b1c3 f8e7'] } }
];
export const LOW = 400, HIGH = 2400, STEP = 50; // ползунок силы
export const okRate = (r) => (r > 0 && Number.isFinite(r) ? Math.max(LOW, Math.min(HIGH, Math.round(r / STEP) * STEP)) : 0);
export const heroFor = (rate) => BOTS.reduce((a, b) => (Math.abs(b.rate - rate) < Math.abs(a.rate - rate) ? b : a)); // чья сила ближе
const line = (r) => 380 + (r - 400) * .78; // общая линия: какое умение нужно для такой силы; числа — из турнира
export const skillOf = (bot, rate) => bot.skill + line(rate) - line(bot.rate);      // у каждого героя к ней своя поправка: характер тоже стоит очков
export const botById = (id) => BOTS.find((b) => b.id === id) || BOTS[0];

export class Engine {
  constructor(make) { this.make = make || (() => new Worker('engine/stockfish-19-lite-single.js')); this.w = null; this.job = null; this.seq = Promise.resolve(); }
  start() {
    if (this.w) return this.ready;
    this.w = this.make(); this.lines = [];
    this.ready = new Promise((res, rej) => {
      this.w.onmessage = (e) => this.hear(typeof e === 'string' ? e : e.data, res);
      this.w.onerror = (e) => { e.preventDefault && e.preventDefault(); rej(new Error('engine')); if (this.job) this.job.rej(new Error('engine')); this.stop(); };
    });
    this.w.postMessage('uci');
    return this.ready;
  }
  hear(l, res) {
    if (typeof l !== 'string') return;
    if (l.startsWith('uciok')) { this.w.postMessage('setoption name Hash value 16'); this.w.postMessage('isready'); return; }
    if (l.startsWith('readyok')) { res(); return; }
    const j = this.job; if (!j) return;
    if (l.startsWith('info ') && l.includes(' pv ')) {
      const n = Number((l.match(/ multipv (\d+)/) || [0, 1])[1]), s = l.match(/ score (cp|mate) (-?\d+)/), pv = l.match(/ pv (\S+)/);
      if (s && !/ (upper|lower)bound/.test(l)) j.lines[n - 1] = { uci: pv[1], pv: l.slice(l.indexOf(' pv ') + 4).trim().split(' '), cp: s[1] === 'cp' ? Number(s[2]) : Math.sign(Number(s[2]) || -1) * (10000 - Math.abs(Number(s[2])) * 10) };
    } else if (l.startsWith('bestmove')) { this.job = null; j.res({ best: l.split(' ')[1], lines: j.lines.filter(Boolean) }); }
  }
  // Подумать над позицией
  think(fen, { depth, ms, pv = 1 }) {
    const run = async () => {
      await this.start();
      return new Promise((res, rej) => {
        this.job = { lines: [], res, rej };
        this.w.postMessage('setoption name MultiPV value ' + pv); this.w.postMessage('position fen ' + fen);
        this.w.postMessage('go' + (depth ? ' depth ' + depth : '') + (ms || !depth ? ' movetime ' + (ms || 500) : ''));
      });
    };
    return (this.seq = this.seq.then(run, run));
  }
  stop() { const w = this.w; this.w = null; this.job = null; this.seq = Promise.resolve(); if (w) try { w.terminate(); } catch (e) { /* уже остановлен */ } }
}

const alone = (fen, me) => !/[nbrqp]/i.test(fen.split(' ')[0].replace(me === 'w' ? /[A-Z]/g : /[a-z]/g, '').replace(/k/i, '')); // у чужих остался один король: фигур мало, считать дальше ничего не стоит

// Ход соперника: сначала любимый дебют, потом движок и то, что он из него увидит. rate — сила, chess — партия целиком: по ней видно повторения. → { uci, hard }
export async function botMove(engine, bot, chess, rate = bot.rate, rnd = Math.random) {
  const skill = skillOf(bot, rate), fen = chess.fen(), all = chess.moves({ verbose: true }), past = chess.history({ verbose: true }), key = (f) => f.split(' ').slice(0, 4).join(' ');
  await engine.start(); // и для книжного хода: дальше движок уже наготове
  const b = past.length < 18 && fromBook(bot.book[chess.turn()], past.map((m) => m.from + m.to), skill, rnd); if (b && all.some((m) => m.from + m.to === b)) return { uci: b, hard: 0 };
  const seen = {}; for (let i = past.length - 1; i >= 0 && !past[i].captured && past[i].piece !== 'p'; i--) { const k = key(past[i].before); seen[k] = (seen[k] || 0) + 1; }
  const after = Object.fromEntries(all.map((m) => [m.from + m.to + (m.promotion || ''), key(m.after)])), r = await engine.think(fen, alone(fen, chess.turn()) ? { depth: 10, pv: 30, ms: 1500 } : plan(skill, rnd));
  const before = [2, 4, 6].map((k) => past[past.length - k]).filter(Boolean).map((m) => m.before); // мои прошлые ходы: старую угрозу заметить легче
  return decide(bot, skill, fen, r.lines, (u) => seen[after[u]] || 0, rnd, before) || { uci: r.best, hard: 0 };
}
