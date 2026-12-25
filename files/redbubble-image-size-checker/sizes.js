/*
 * The smallest picture each Redbubble product takes, in pixels, from Redbubble's help article "Dimensions & Format"
 * (help.redbubble.com/hc/en-us/articles/202270679-Dimensions-Format, updated 16 December 2026, read 25 December 2026),
 * and TeePublic's two limits (teepublic.zendesk.com/hc/en-us/articles/4409831531031). The chart in the page is the same
 * list in HTML; the test compares the two.
 * An entry is [product, width, height]. The groups marked `turn` are printed upright or on their side, so there the
 * picture may be turned too.
 */
window.ProductSizes = (() => {
  'use strict';

  const GROUPS = [
    { name: 'Clothing', products: [
      ['Men’s Graphic T-Shirts', 3873, 4814],
      ['Premium T-Shirts', 2875, 3900],
      ['Women’s Sleeveless Tops', 3870, 4280],
      ['Women’s A-Line Dress', 6310, 6230],
      ['All other clothing', 2400, 3200],
      ['Socks', 6300, 5848],
      ['Baseball Caps and Dad Hats', 2400, 1140],
      ['Bucket Hats', 2040, 1140],
      ['Pins', 1000, 1000],
    ] },
    { name: 'Stickers', products: [
      ['Stickers, small', 600, 800],
      ['Stickers, medium', 1100, 1100],
      ['Stickers, large', 1700, 1700],
      ['Stickers, extra large', 2800, 2800],
    ] },
    { name: 'Bags', products: [
      ['Cotton Tote Bags', 2400, 3200],
      ['All Over Print Tote Bags, small', 2175, 2175],
      ['All Over Print Tote Bags, medium', 2625, 2625],
      ['All Over Print Tote Bags, large', 2950, 2950],
      ['Zipper Pouches', 4600, 3000],
    ] },
    { name: 'Phone cases', products: [
      ['Phone Cases', 1187, 1852],
      ['MagSafe Phone Cases', 1332, 2051],
    ] },
    { name: 'Home', products: [
      ['Mugs, standard', 2700, 1120],
      ['Mugs, tall', 2700, 1624],
      ['Coasters', 1860, 1860],
      ['Acrylic Blocks', 1860, 1860],
      ['Magnets', 2800, 2800],
      ['Throw Pillows', 3225, 3225],
      ['Aprons', 4065, 4950],
      ['Tapestries', 7632, 6480],
      ['Throw Blankets', 7632, 6480],
      ['Jigsaw Puzzles', 9075, 6201],
    ] },
    { name: 'Stationery', products: [
      ['Spiral Notebooks', 1756, 2481],
      ['Hardcover Journals', 3502, 2385],
      ['Mouse Pads', 2559, 2165],
      ['Desk Mats', 8268, 4331],
    ] },
    { name: 'Cards', turn: true, products: [
      ['Greeting Cards', 1600, 2400],
      ['Postcards', 2400, 1600],
    ] },
    { name: 'Wall art', turn: true, products: [
      ['Posters, small', 1260, 1980],
      ['Posters, medium', 1980, 3060],
      ['Posters, large', 2700, 4140],
      ['Posters, extra large', 4140, 6300],
      ['Art Prints, small', 1200, 2000],
      ['Art Prints, medium', 1440, 2520],
      ['Art Prints, large', 1920, 3200],
      ['Art Prints, extra large', 2560, 4096],
      ['Framed Art Prints, small', 1200, 2000],
      ['Framed Art Prints, medium', 1440, 2520],
      ['Framed Art Prints, large', 1920, 3200],
      ['Framed Art Prints, extra large', 2560, 4096],
      ['Photographic Prints, small', 1522, 2322],
      ['Photographic Prints, medium', 2090, 3170],
      ['Photographic Prints, large', 2498, 3778],
      ['Canvas Prints, small', 1600, 2400],
      ['Canvas Prints, medium', 2160, 3240],
      ['Canvas Prints, large', 2560, 3840],
      ['Canvas Prints, extra large', 3072, 4608],
    ] },
  ];
  const PRODUCTS = GROUPS.flatMap(({ products, turn }) => products.map(([name, width, height]) => ({ name, width, height, turn: !!turn })));

  // What Redbubble does not accept at all, and what TeePublic asks for: the first of the artwork alone, without the empty
  // edges around it, the second of the file.
  const LIMITS = { side: 13500, bytes: 300 * 1024 * 1024 };
  const TEEPUBLIC = { least: [1500, 1995], every: [5000, 5500] };

  // The sizes the page offers to save copies in.
  const TARGETS = [[4500, 5400], [5000, 5500], [7632, 6480], [9075, 6480]];

  const covers = (width, height, needsWidth, needsHeight) => width >= needsWidth && height >= needsHeight;
  const takes = (product, width, height) => covers(width, height, product.width, product.height) || (product.turn && covers(width, height, product.height, product.width));

  function redbubble(width, height) {
    const fit = [], small = [];
    for (const product of PRODUCTS) (takes(product, width, height) ? fit : small).push(product);
    return { fit, small };
  }

  // 'png': another kind of file; 'small', 'some' or 'every': which of its products TeePublic can offer.
  function teepublic({ kind, width, height, artwork }) {
    if (kind !== 'png') return 'png';
    if (!covers(artwork.width, artwork.height, ...TEEPUBLIC.least)) return 'small';
    return covers(width, height, ...TEEPUBLIC.every) ? 'every' : 'some';
  }

  return { GROUPS, PRODUCTS, LIMITS, TEEPUBLIC, TARGETS, redbubble, teepublic };
})();
