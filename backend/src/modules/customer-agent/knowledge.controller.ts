import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
} from "@nestjs/common";
import { RequirePermissions } from "@core/decorators/require-permissions.decorator";
import { CurrentUser } from "@core/decorators/current-user.decorator";
import { KnowledgeService } from "./knowledge.service";
@Controller("admin/knowledge")
export class KnowledgeController {
  constructor(private service: KnowledgeService) {}
  @Get()
  @RequirePermissions("MARKETING_BLOG_MANAGE")
  list() {
    return this.service.dashboard();
  }
  @Get("shipping")
  @RequirePermissions("MARKETING_BLOG_MANAGE")
  preview() {
    return this.service.shippingPreview();
  }
  @Post(":version/:action")
  @RequirePermissions("MARKETING_BLOG_MANAGE")
  change(
    @CurrentUser("userId") actor: string,
    @Param("version") version: string,
    @Param("action") action: string,
  ) {
    if (!/^[a-f0-9]{64}$/.test(version) || !actor)
      throw new BadRequestException();
    if (action === "shipping") return this.service.shipping(actor, version);
    if (action !== "approve" && action !== "sync" && action !== "revoke")
      throw new BadRequestException();
    return this.service.review(actor, version, action);
  }
}
