"""Product title review for the two fixed snapshots. IDs index sources.products()."""

from collections import defaultdict


def ids(spec):
    for field in spec.split():
        ends = field.split("-")
        yield from range(int(ends[0]), int(ends[-1]) + 1)


def catalog():
    groups = {}
    for group, laz, tiki in [
        (
            "hair",
            "0-102",
            "59 62 66 70 73 75 83 87 106 127 134 139 141 142 148 152 154-156 163 164 167-169 176 177",
        ),
        (
            "makeup",
            "210-212 214-217 222-224 226 227 236 237 239 240 243 246 247 249-251 253 256 258 259 261 262 266 268 270 271 273 275 276 278-280 282-284 286-288 292-294 297-299 301-306 308 310 311",
            "71 79 81 88 92 100 108 114 115 132 173",
        ),
        (
            "skin",
            "313-331 333-342 344-350 352-375 377-408 410-417 452 476 481 488 490",
            "1 3-43 49 50 53-57 61 63-65 68 69 72 74 77 78 80 84 86 89 91 93-99 101-104 110-113 118 119 121-123 126 129 143 144 149-151 158 160 162 171 172 174 175 183-187 189 193 195 197",
        ),
        (
            "body",
            "418-423 425-433 435 436 438 440 442-444 446-449 451 453-460 462 463 465-467 469-474 478-480 482-487 489 491 493 495 496 498 499 501 503-509 511 514 515 517-528",
            "2 44-48 51 52 60 67 82 85 125 128 130 131 135 145 146 166 170 188 190 191 194 196",
        ),
        ("fragrance", "530-539 541 542 544 546-592 594-613 615-629", "117 124 157"),
    ]:
        for prefix, spec in [("T", tiki), ("L", laz)]:
            for i in ids(spec):
                code = prefix + str(i)
                if code in groups:
                    raise ValueError(code)
                groups[code] = group
    # Conservative blocks by shared line or uncertain variants, including bundles.
    blocks = """
    L0 L7
    L2 L34 T62
    L3 L56 L70 L99 T106 T139 T154 T168 T177
    L4 T66
    L5 L16
    L8 L15 L21 L23 L44 L65 L97
    L68 L78
    T155 T164
    L10 L53 L63 L67 L102
    L11 L31 L57 L79
    L12 L51 L72 L83 L98
    L13 L47 L90
    L14 L36 L58
    L17 L24
    L18 L45 L55 L84
    L20 L39 L91 T59 T70 T75
    L22 L75 L100
    L25 L46 L69 L77 L95
    L30 L38 L42
    L35 L82 L92 T148
    L37 L50 L64 T142 T163
    L52 L66 L85
    L60 L81 T152 T167 T169
    L61 L88
    L76 L89 T176
    L210 L217 L249 L250 L280 L311
    L211 L256 L283 L299 L305
    L214 L303 L306 L308
    L259 L262
    L282 L302
    T81 T88 T100
    T115 T132
    L319 L384 L395
    L320 L387 L394
    L330 L398
    L337 L379
    L355 L361
    L356 T98
    L360 L362
    L367 T103
    L400 L401
    L410 L402
    T1 T4 T184
    T3 T6
    T8 T93 T189
    T9 T12 T13 T28 T183
    T16 T24
    T17 T195
    T18 T49 T50 T54 T55
    T20 T32 T36
    T21 T99
    T23 T186
    T25 T26 T33 T34 T35
    T27 T29 T37 T41
    T42 T43
    T53 T56
    T61 T63 T91
    T68 T69
    T74 T78
    T84 T89
    T118 T101
    T129 T150
    L425 L431 L442 L435 L438 L449 L451 L493 L504
    L426 L456 L458 L471 L480 L508 L511
    L433 L503
    L440 L444
    L448 L457 L491
    L453 L460 L462 L466 T44 T52
    L459 L470
    L465 L527
    L467 L517
    L469 L473 L484 L485 L495 L518 L519 L521 L525 L528 T67 T166
    T46 T51 T196
    T47 T188 T190 T194
    T82 T125
    T130 T145
    L530 L532 L576 L586 L626
    L537 L566 L594
    L542 L547 L571 L575 L609 L622
    L544 L550 L588 L620
    L554 L589 L615
    L558 L617
    L560 L584
    L565 L592
    L568 L570
    L577 L596 L600
    L603 L604 L610
    """
    # Also retain the previous project grouping of Tiki variants.
    from annotation.g41b import PRODUCTS, archive

    titles = archive()
    prior = defaultdict(set)
    for lines in PRODUCTS.values():
        for line in lines:
            for i in line:
                prior[str(line[0])].add("tiki:" + titles[i][0])
    family = {code: code for code in groups}
    for line in blocks.strip().splitlines():
        for code in line.split():
            if family[code] != code or groups[code] != groups[line.split()[0]]:
                raise ValueError(code)
            family[code] = line.split()[0]
    return groups, family, prior


# Unopened families chosen by title only. All earlier study products are excluded.
TEST = [
    "L26",
    "L68",
    "L259",
    "L329",
    "L348",
    "L378",
    "L405",
    "T16",
    "T15",
    "T23",
    "T115",
    "T156",
    "T110",
    "T27",
    "T77",
    "T102",
    "T119",
    "T149",
    "T171",
    "L419",
    "L435",
    "L440",
    "L448",
    "L455",
    "L474",
    "L483",
    "L514",
    "L523",
    "T82",
    "T128",
    "T131",
    "L531",
    "L541",
    "L552",
    "L558",
    "L565",
    "L581",
    "L605",
    "L619",
    "L629",
    "T117",
]
DEV = [
    "L304",
    "L349",
    "L371",
    "T3",
    "T9",
    "T19",
    "T104",
    "T144",
    "T155",
    "T20",
    "T53",
    "L420",
    "L428",
    "L436",
    "L478",
    "L482",
    "L489",
    "L498",
    "L507",
    "L515",
    "L421",
    "T60",
    "T130",
    "L535",
    "L544",
    "L554",
    "L561",
    "L572",
    "L580",
    "L602",
    "L611",
    "L623",
    "T124",
]
