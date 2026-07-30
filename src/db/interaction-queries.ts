import { Prisma, TargetType } from "@/db/types"
import { prisma } from "@/db/client"



function isPrismaKnownError(error: unknown, code: string) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
}

export async function toggleCommentLike(params: {
  userId: number
  commentId: string
  senderName: string
}) {
  const comment = await prisma.comment.findUnique({
    where: { id: params.commentId },
    select: {
      id: true,
      postId: true,
      userId: true,
      content: true,
      likeCount: true,
    },
  })

  const targetUserId = comment?.userId ?? null

  const nextState = await prisma.$transaction(async (tx) => {
    const deleted = await tx.like.deleteMany({
      where: {
        userId: params.userId,
        targetType: TargetType.COMMENT,
        targetId: params.commentId,
      },
    })

    if (deleted.count > 0) {
      await tx.comment.updateMany({
        where: { id: params.commentId, likeCount: { gt: 0 } },
        data: { likeCount: { decrement: 1 } },
      })
      const updatedComment = await tx.comment.findUnique({
        where: { id: params.commentId },
        select: { likeCount: true },
      })
      return { liked: false, likeCount: updatedComment?.likeCount ?? 0 }
    }

    let created = false
    try {
      await tx.like.create({
        data: {
          userId: params.userId,
          targetType: TargetType.COMMENT,
          targetId: params.commentId,
          commentId: params.commentId,
        },
      })
      created = true
    } catch (error) {
      if (!isPrismaKnownError(error, "P2002")) {
        throw error
      }
    }

    const updatedComment = created
      ? await tx.comment.update({
          where: { id: params.commentId },
          data: { likeCount: { increment: 1 } },
          select: { likeCount: true },
        })
      : await tx.comment.findUnique({
          where: { id: params.commentId },
          select: { likeCount: true },
        })

    return {
      liked: true,
      likeCount: updatedComment?.likeCount ?? 0,
    }
  })

  return {
    liked: nextState.liked,
    postId: comment?.postId ?? null,
    targetUserId,
    notificationTargetUserId: comment && comment.userId !== params.userId ? comment.userId : null,
    commentPreview: comment?.content.slice(0, 80) ?? "",
    likeCount: nextState.likeCount,
  }
}




export async function togglePostLike(params: {
  userId: number
  postId: string
  senderName: string
}) {
  const post = await prisma.post.findUnique({
    where: { id: params.postId },
    select: {
      id: true,
      authorId: true,
      title: true,
    },
  })

  const targetUserId = post?.authorId ?? null

  const liked = await prisma.$transaction(async (tx) => {
    const deleted = await tx.like.deleteMany({
      where: {
        userId: params.userId,
        targetType: TargetType.POST,
        targetId: params.postId,
      },
    })

    if (deleted.count > 0) {
      await tx.post.updateMany({
        where: { id: params.postId, likeCount: { gt: 0 } },
        data: { likeCount: { decrement: 1 } },
      })
      return false
    }

    try {
      await tx.like.create({
        data: {
          userId: params.userId,
          targetType: TargetType.POST,
          targetId: params.postId,
          postId: params.postId,
        },
      })
    } catch (error) {
      if (!isPrismaKnownError(error, "P2002")) {
        throw error
      }
      return true
    }

    await tx.post.update({ where: { id: params.postId }, data: { likeCount: { increment: 1 } } })
    return true
  })

  return {
    liked,
    targetUserId,
    notificationTargetUserId: post && post.authorId !== params.userId ? post.authorId : null,
    postTitle: post?.title ?? "",
  }
}



export async function togglePostFavorite(params: {
  userId: number
  postId: string
}) {
  const favored = await prisma.$transaction(async (tx) => {
    const deleted = await tx.favorite.deleteMany({
      where: {
        userId: params.userId,
        postId: params.postId,
      },
    })

    if (deleted.count > 0) {
      await tx.post.updateMany({
        where: { id: params.postId, favoriteCount: { gt: 0 } },
        data: { favoriteCount: { decrement: 1 } },
      })
      return false
    }

    try {
      await tx.favorite.create({
        data: {
          userId: params.userId,
          postId: params.postId,
        },
      })
    } catch (error) {
      if (!isPrismaKnownError(error, "P2002")) {
        throw error
      }
      return true
    }

    await tx.post.update({ where: { id: params.postId }, data: { favoriteCount: { increment: 1 } } })
    return true
  })

  return {
    favored,
  }
}



