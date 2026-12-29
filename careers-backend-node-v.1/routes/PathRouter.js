var express = require("express");
var router = express.Router();

const PathController = require("../controllers/PathsController");
const { verifyToken, requireApprovedPartner } = require("../middlewares/authJwt");

// ADD NEW PATH
router.post("/add", requireApprovedPartner, PathController.addPath);
router.put("/submit", requireApprovedPartner, PathController.submitForApproval);
router.patch("/edit", requireApprovedPartner, PathController.editPath);

// GET PATHS (general fetch)
router.get("/get", PathController.getPath);

// GET PATHS (specific criteria)
router.get("/get/specific", PathController.getPathSpecific);

// POST BASED SEARCH
router.post("/get", PathController.getPathNormal);

// DELETE PATH
router.delete("/delete/:id", PathController.deletePath);

// RESTORE PATH (requires token)
router.put("/restore/:id", [verifyToken], PathController.restorePath);

// UPDATE MULTIPLE FIELDS
router.put("/updateFields", PathController.updateFields);

// EDIT PATH
router.put("/update/:id", PathController.updatePath);


// GET ACTIVE PATHS
router.get("/active", PathController.getActivePaths);

//FOR REACTIVATING PATHS
router.put("/reactivate/:id", PathController.reactivatePath);

router.put("/reactivate/:id", PathController.reactivateInactivePath);


// UPDATE PATH STATUS
router.put("/updatepath/:id", PathController.updatePathStatus);

router.put("/requestchanges/:id", PathController.requestChanges);

router.patch("/reply/:pathId/:changeRequestId", PathController.replyToChangeRequest);

router.patch("/address/:pathId/:changeRequestId", PathController.markChangeRequestAddressed);

const PathFitController = require("../controllers/PathFitController");

// [STAR] VIEW PATH BY MONGO ID (IMPORTANT for frontend View Page)
router.get("/viewpath/:path_id", PathController.getPathById);

// [HOT] PERSONALIZED PATH FIT ANALYSIS
router.get("/fit-analysis/:pathId", PathFitController.getSinglePathFit);
router.post("/batch-fit-analysis", PathFitController.getBatchPathFit);

// BULK UPLOAD PATHS
router.post("/bulk", PathController.uploadBulkPaths);

module.exports = router;
