import { wishPost } from "@/features/customer-agent/wishlist-server";
export async function POST(request: Request) {
  return wishPost(request, "wishlist/chat");
}
