// Text enters here after accent folding and private/navigation checks in interpret.
// Match the question topic, never a benefit, amount or fulfillment decision.
const periodQuestion =
  /\b(thoi han|han doi|bao lau|may ngay|bao nhieu ngay|trong vong|tinh tu|den khi nao|toi khi nao)\b/;
export const shippingFee =
  /\b(phi (ship|giao|van chuyen)|freeship|mien phi (giao|van chuyen|ship))\b/;
const retailer = /\b(showroom|cua hang|(?:tai|o) quay|tai shop)\b/;
const online = /\b(online|web|website)\b/;
export function policyTerms(s: string) {
  return s
    .replace(/\b(ko|khum|k0)\b/g, "khong")
    .replace(/[?!.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function policyTopics(input: string) {
  const q = policyTerms(input);
  const loyalty = /\b(diem|xu)\b/.test(
    q.replace(/\b(trang diem|dia diem|thoi diem|xuat xu)\b/g, " "),
  );
  const refund =
    /\b(tien hoan|hoan tien|nhan lai tien|tien ve|tien tra ve|tien duoc hoan|hoan lai tien)\b/.test(
      q,
    );
  const redeem =
    loyalty &&
    /\b(quy doi|bao nhieu tien|may dong|dung (chung )?(diem|xu)|doi (diem |xu )?(ra|sang|thanh) tien|tru tien|doi ra duoc)\b/.test(
      q.replace(/\bhan (?:su )?dung\b/g, "han"),
    );
  const expiry =
    loyalty &&
    (/\b(het han|thoi han|han su dung|han dung (cua )?(diem|xu)|han (diem|xu)|de lau|mat diem|mat xu|diem co mat|xu co mat|het hieu luc|het han dung)\b/.test(
      q,
    ) ||
      (!refund && !shippingFee.test(q) && periodQuestion.test(q)));
  const earn =
    loyalty &&
    (!expiry ||
      /\b(cach tinh|tinh sao|bao nhieu diem|the nao|ty le|he so)\b/.test(q)) &&
    (/\b(tich (luy |duoc )?(diem|xu)|cong (xu|diem)|hang thanh vien|hang hoi vien)\b/.test(
      q,
    ) ||
      (!redeem &&
        !expiry &&
        /\btich\b/.test(q.replace(/\btru diem tich luy\b/g, "tru diem"))));
  const express = /\b(hoa toc|giao nhanh|giao (trong )?2h)\b/.test(q);
  const mistake =
    /\b(giao|gui|nhan) (sai|nham)\b/.test(q) ||
    (/\b(giao|van chuyen|nhan hang|luc nhan|mo hop|mo kien( hang)?|doi|tra|yeu cau|bao loi)\b/.test(
      q,
    ) &&
      /\b(be|vo|nut|hong|hu hai|hu hong|mop|do vo|loi san pham|san pham loi|bi loi|loi voi xit|ro ri)\b/.test(
        q,
      ) &&
      !/\b(bao bi|vo hop|vo chai|chong vo|chong soc|phong vo)\b/.test(q));
  const irritation =
    /\b(kich ung|di ung)\b/.test(q) &&
    /\b(doi|tra|hoan|bao hanh|xu ly|boi thuong|chinh sach|gui yeu cau)\b/.test(
      q,
    );
  const changeMind =
    /\b(doi y|khong ung y)\b/.test(q) &&
    /\b(doi tra|doi hang|tra hang|doi lai)\b/.test(q);
  const returns =
    !mistake &&
    !irritation &&
    !changeMind &&
    (/\b(doi tra|doi hang)\b/.test(
      refund ? q.replace(/\b(doi tra|doi hang) xong\b/g, "") : q,
    ) ||
      (!refund &&
        /\btra hang\b/.test(q.replace(/\bkiem tra hang\b/g, "kiem hang"))));
  const pickup =
    /\bclick & collect\b/.test(q) ||
    /\bnhan (hang )?(tai|o) showroom\b/.test(q) ||
    (online.test(q) &&
      /\b(cua hang|showroom|shop|quay)\b.*\b(lay|nhan)\b|\b(lay|nhan) (hang )?(o|tai) (shop|cua hang|showroom)\b/.test(
        q,
      ));
  const inStore =
    !pickup &&
    retailer.test(q) &&
    online.test(q) &&
    /\b(gia|khuyen mai|uu dai|giam gia)\b/.test(q);
  const testProduct =
    /\b(tester|mau thu|thu son|thu mau|thu truoc khi mua)\b/.test(q) &&
    /\b(ghe|showroom|quay|cua hang|truoc khi mua)\b/.test(q);
  const aboutOrigin =
    /\b(hang that|chinh hang|chong gia|hang gia)\b/.test(q) &&
    !/\b(tim|goi y|gia duoi|mua giup)\b/.test(q);
  const topics = {
    expiry,
    redeem,
    earn,
    birthday: /\bsinh nhat\b/.test(q),
    refund,
    inspection:
      /\b(dong kiem|kiem hang khi nhan|mo hop kiem tra|xem hang truoc|kiem tra hang truoc|cho kiem truoc)\b/.test(
        q,
      ),
    pickup,
    privacy: /\b(chinh sach bao mat|quyen rieng tu|bao mat thong tin)\b/.test(
      q,
    ),
    fees: shippingFee.test(q) || /\bchinh sach giao hang\b/.test(q),
    express,
    delivery:
      !express &&
      /\b(thoi gian giao|bao lau.*giao hang|giao hang.*(bao lau|may ngay))\b/.test(
        q,
      ),
    mistake,
    irritation,
    changeMind,
    deadline: returns && periodQuestion.test(q),
    returns: returns && !periodQuestion.test(q),
    origin: aboutOrigin,
    productExpiry:
      !loyalty && /\b(han (su )?dung|han mo nap|pao|exp)\b/.test(q),
    label: /\btem (phu|niem phong)\b/.test(q) && !returns && !changeMind,
    packaging: /\b(bao bi|mui huong)\b.*\b(khac|thay doi|lan truoc)\b/.test(q),
    packing: /\b(chong soc|dong goi.*(vo|hang|the nao|ra sao))\b/.test(q),
    skinScan: /\bsoi da\b/.test(q),
    tester: testProduct,
    priceParity: inStore,
  };
  return (Object.keys(topics) as (keyof typeof topics)[]).filter(
    (k) => topics[k],
  );
}

export function publicPolicySignal(q: string) {
  // Unsupported delivery questions should not become catalog searches.
  return (
    /\b(giao hang (qua|sang|quoc te)|gia tai showroom|phi cod|tra hang)\b/.test(
      q,
    ) || policyTopics(q).length > 0
  );
}
